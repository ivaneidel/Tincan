import { b64, createInvite, deriveRoot, encodeInvite, memberKeys, memberRoot, open as unseal, pairId, pairingKey, privateRoot, randomId, seal, topicFor, unb64, type Invite } from './crypto'
import type { Link, LinkEvents } from './link'
import { KEEP_DAYS, type Bus } from './relay'
import type { Contact, Group, GroupLine, Member, Store } from './store'

export const MAX_GROUP = 6
export const MAX_NAME = 40
export const DOOR_MS = 24 * 3600_000

/** Travels between contacts, before someone is a member. */
type ToContact =
  | { g: 'invite'; id: string; name: string; by: Member }
  | { g: 'join'; id: string; pk: string; name: string }
  | { g: 'no'; id: string }
/** Travels between members. */
type ToMember =
  | { g: 'list'; v: number; name: string; members: Member[] }
  | { g: 'say'; mid: string; text: string }
  | { g: 'bye' }
  | { g: 'private' }
/** Through the door: from someone with the code, and the creator's answer, which only that person can open. */
interface Knock { pk: string; name: string; again?: boolean; /** Sealed proof that this same person, already inside under another key, takes the request back. */ undo?: string }
type Welcome = { id: string; name: string; by: Member } | { full: true }

export interface GroupEvents {
  /** Members, invitations or connection states changed. */
  changed(group: string): void
  lines(group: string): void
  app(group: string, member: string, channel: string, data: unknown): void
  /** A member wants to write privately, or I do. */
  contact?(c: Pick<Contact, 'id' | 'name' | 'role' | 'root'>): void
  /** I was let in: what I was waiting for is now this group. */
  entered?(waiting: string, group: string): void
  sound?(group: string, member: string, stream: MediaStream): void
}

const clean = (s: unknown) => String(s ?? '').trim().slice(0, MAX_NAME)
const validKey = (pk: unknown): pk is string => { try { return typeof pk === 'string' && unb64(pk).length === 32 && b64(unb64(pk)) === pk } catch { return false } }

/**
 * A group is a list of public keys plus an ordinary link for every pair of members.
 * Only the creator edits the list. Everything here is delivered in order and can safely run twice.
 */
export class Groups {
  private all = new Map<string, Group>()
  private links = new Map<string, { link: Link; contact: Contact }>()
  private lane: Promise<unknown> = Promise.resolve()

  constructor(
    private store: Store,
    private open: (c: Contact, on: LinkEvents) => Link,
    /** Queues something for one of my contacts. */
    private tell: (contact: string, x: ToContact) => Promise<void>,
    private on: GroupEvents,
    private bus: Bus | null = null,
  ) {}

  async load() {
    for (const g of await this.store.groups()) this.all.set(g.id, g)
    for (const c of await this.store.contacts()) {
      if (!c.group) continue
      if (!this.all.has(c.group)) { await this.store.removeContact(c.id); continue }
      this.connect(c)
      if (c.retired) this.tidy(c.id)
    }
    this.tendDoors()
  }
  stop() { clearInterval(this.knocker); for (const id of this.doors.keys()) this.bus?.unsubscribe('door-' + id); this.doors.clear() }

  /** Changes run one at a time: two people may answer an invitation at the same moment. */
  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const run = this.lane.then(job)
    this.lane = run.catch(() => {})
    return run
  }
  create = (name: string, myName: string, contacts: string[]) => this.inTurn(() => this.doCreate(name, myName, contacts))
  invite = (id: string, contacts: string[]) => this.inTurn(() => this.doInvite(id, contacts))
  cancelInvite = (id: string, contact: string) => this.inTurn(() => this.doCancel(id, contact))
  accept = (id: string, myName: string) => this.inTurn(() => this.doAccept(id, myName))
  decline = (id: string) => this.inTurn(() => this.doDecline(id))
  say = (id: string, text: string) => this.inTurn(() => this.doSay(id, text))
  remove = (id: string, pk: string) => this.inTurn(() => this.doRemove(id, pk))
  leave = (id: string) => this.inTurn(() => this.doLeave(id))
  read = (id: string) => this.inTurn(() => this.doRead(id))
  openDoor = (id: string) => this.inTurn(() => this.doOpenDoor(id))
  closeDoor = (id: string) => this.inTurn(async () => { const g = this.all.get(id); if (g?.door) await this.save({ ...g, door: undefined }) })
  knock = (invite: Invite, myName: string) => this.inTurn(() => this.doKnock(invite, myName))
  writePrivately = (id: string, pk: string) => this.inTurn(() => this.doPrivate(id, pk))
  /** Group data that arrived from a contact. */
  fromContact = (contact: string, raw: unknown) => this.inTurn(() => this.hearContact(contact, raw))

  // ── Looking ──────────────────────────────────────────────

  get(id: string) { return this.all.get(id) }
  visible() { return [...this.all.values()].filter(g => g.state !== 'left') }
  isCreator(g: Group) { return !!g.me && g.creator === g.me.pk }
  others(g: Group) { return g.members.filter(m => m.pk !== g.me?.pk) }
  linkTo(group: string, pk: string) { for (const l of this.links.values()) if (l.contact.group === group && l.contact.member === pk) return l.link }
  contactOf(group: string, pk: string) { for (const l of this.links.values()) if (l.contact.group === group && l.contact.member === pk) return l.contact }
  everyLink() { return [...this.links.values()].map(l => l.link) }
  room(g: Group) { return MAX_GROUP - g.members.length - g.asked.length }

  /** How far a line of mine has got: members who have it, out of those it went to and who are still here. */
  progress(line: GroupLine) {
    const to = Object.entries(line.to ?? {}).flatMap(([id, seq]) => { const l = this.links.get(id); return l && !l.contact.retired ? [{ link: l.link, seq }] : [] })
    return { total: to.length, delivered: to.filter(x => x.link.confirmed >= x.seq).length, sent: to.every(x => x.link.handed >= x.seq) }
  }

  // ── Doing ────────────────────────────────────────────────

  private async doCreate(name: string, myName: string, contacts: string[]): Promise<Group> {
    const me = memberKeys()
    const g: Group = {
      id: randomId(16), name: clean(name), v: 1, creator: me.pk, me, members: [{ pk: me.pk, name: clean(myName) }],
      asked: [], gone: [], state: 'open', unread: 0, lastAt: Date.now(),
    }
    await this.save(g)
    await this.doInvite(g.id, contacts)
    return g
  }

  private async doInvite(id: string, contacts: string[]) {
    const g = this.all.get(id)
    if (!g || !this.isCreator(g)) return
    const fresh = contacts.filter(c => !g.asked.includes(c)).slice(0, this.room(g))
    await this.save({ ...g, asked: [...g.asked, ...fresh] })
    const by = g.members.find(m => m.pk === g.creator)!
    for (const c of fresh) await this.tell(c, { g: 'invite', id, name: g.name, by })
  }
  private async doCancel(id: string, contact: string) {
    const g = this.all.get(id)
    if (g) await this.save({ ...g, asked: g.asked.filter(c => c !== contact) })
  }

  private async doAccept(id: string, myName: string) {
    const g = this.all.get(id)
    if (!g || g.state !== 'invited' || !g.via) return
    const me = memberKeys()
    const mine: Group = { ...g, me, state: 'open', v: 0, members: [g.members[0], { pk: me.pk, name: clean(myName) }] }
    await this.save(mine)
    await this.meet(mine, g.members[0])
    await this.tell(g.via, { g: 'join', id, pk: me.pk, name: clean(myName) })
  }
  private async doDecline(id: string) {
    const g = this.all.get(id)
    if (!g || g.state !== 'invited') return
    if (g.via) await this.tell(g.via, { g: 'no', id })
    await this.erase(id)
  }

  private async doSay(id: string, text: string) {
    const g = this.all.get(id)
    if (!g?.me || g.state !== 'open') return
    const mid = randomId(), to = this.others(g).flatMap(m => this.contactOf(id, m.pk)?.id ?? [])
    const copies = await this.store.addGroupMessage(
      { group: id, mid, from: g.me.pk, name: '', text, at: Date.now() }, to, { g: 'say', mid, text } satisfies ToMember)
    for (const m of copies) this.links.get(m.contact)?.link.added(m.seq)
    this.on.lines(id)
  }

  private async doRemove(id: string, pk: string) {
    const g = this.all.get(id)
    if (!g || !this.isCreator(g) || pk === g.creator) return
    // Whoever is put out must not come straight back in with the same code.
    await this.publish({ ...g, members: g.members.filter(m => m.pk !== pk), v: g.v + 1, door: undefined }, pk)
    await this.retire(id, pk)
  }

  /** Says goodbye to everyone and disappears once they have all heard it. */
  private async doLeave(id: string) {
    const g = this.all.get(id)
    if (!g) return
    if (g.state === 'closed' || !this.others(g).length) return this.erase(id)
    await this.save({ ...g, state: 'left' })
    for (const m of this.others(g)) {
      await this.linkTo(id, m.pk)?.sendControl({ g: 'bye' } satisfies ToMember)
      await this.retire(id, m.pk)
    }
  }

  private async doRead(id: string) {
    const g = this.all.get(id)
    if (g?.unread) { g.unread = 0; await this.store.patchGroup(id, x => { x.unread = 0 }) }
  }

  // ── Hearing ──────────────────────────────────────────────

  private async hearContact(contact: string, raw: unknown) {
    const x = raw as ToContact
    if (typeof x?.id !== 'string') return
    const g = this.all.get(x.id)
    if (x.g === 'invite') {
      if ((g && g.state !== 'closed') || !validKey(x.by?.pk)) return
      const by = { pk: x.by.pk, name: clean(x.by.name) }
      await this.save({ id: x.id, name: clean(x.name), v: 0, creator: by.pk, members: [by], me: null, asked: [], gone: [], state: 'invited', via: contact, unread: 1, lastAt: Date.now() })
    } else if (g && this.isCreator(g) && g.state === 'open' && g.asked.includes(contact)) {
      const asked = g.asked.filter(c => c !== contact)
      if (x.g === 'no') return this.save({ ...g, asked })
      if (x.g !== 'join' || !validKey(x.pk) || g.members.length >= MAX_GROUP) return
      const member = { pk: x.pk, name: clean(x.name) }, next = { ...g, asked, v: g.v + 1, members: [...g.members.filter(m => m.pk !== x.pk), member] }
      await this.meet(next, member)
      await this.publish(next)
    }
  }

  private async fromMember(c: Contact, raw: unknown) {
    const x = raw as ToMember, g = this.all.get(c.group!)
    if (!g || g.state !== 'open') return
    const who = g.members.find(m => m.pk === c.member)
    if (x?.g === 'say' && typeof x.mid === 'string' && typeof x.text === 'string') {
      await this.store.addLine({ group: g.id, mid: c.id + x.mid.slice(0, 32), from: c.member!, name: who?.name ?? c.name, text: x.text.slice(0, 4000), at: Date.now() })
      const saved = (await this.store.groups()).find(s => s.id === g.id)
      if (saved) { g.unread = saved.unread; g.lastAt = saved.lastAt }
      this.on.lines(g.id)
    } else if (x?.g === 'private') {
      if (who) this.on.contact?.(this.privateContact(g, who))
    } else if (x?.g === 'bye') {
      const members = g.members.filter(m => m.pk !== c.member), gone = [...g.gone, c.member!]
      if (this.isCreator(g)) await this.publish({ ...g, members, gone, v: g.v + 1 }, c.member)
      else await this.save({ ...g, members, gone })
      await this.retire(g.id, c.member!)
    } else if (x?.g === 'list' && c.member === g.creator && x.v > g.v && Array.isArray(x.members)) await this.adopt(g, x)
  }

  private async adopt(g: Group, x: Extract<ToMember, { g: 'list' }>) {
    const members = x.members.filter(m => validKey(m?.pk) && !g.gone.includes(m.pk)).slice(0, MAX_GROUP).map(m => ({ pk: m.pk, name: clean(m.name) }))
    if (!members.some(m => m.pk === g.me!.pk)) {
      await this.save({ ...g, v: x.v, state: 'closed' })
      for (const m of this.others(g)) await this.retire(g.id, m.pk)
      return
    }
    const next = { ...g, v: x.v, name: clean(x.name), members }
    for (const m of this.others(next)) await this.meet(next, m)
    for (const m of this.others(g)) if (!members.some(n => n.pk === m.pk)) await this.retire(g.id, m.pk)
    await this.save(next)
  }

  // ── The door: joining with a code ────────────────────────

  private doors = new Map<string, string>()
  private knocker?: ReturnType<typeof setInterval>
  private patience = new Map<string, { since: number; last: number }>()

  /** The group's code, the same one while it is valid. */
  codeOf(g: Group): string | null {
    return g.door && g.door.until > Date.now() ? encodeInvite({ publicKey: unb64(g.door.pk), secret: unb64(g.door.secret), group: true }) : null
  }
  private async doOpenDoor(id: string): Promise<string | null> {
    const g = this.all.get(id)
    if (!g || !this.isCreator(g) || g.state !== 'open') return null
    const code = this.codeOf(g)
    if (code) return code
    const i = createInvite()
    const next: Group = { ...g, door: { pk: b64(i.publicKey), secret: b64(i.secret), sk: i.privateKey, until: Date.now() + DOOR_MS, seen: [] } }
    await this.save(next)
    return this.codeOf(next)
  }

  /** Uses a code. The request waits on the relays, so the creator need not be there now. */
  private async doKnock(invite: Invite, myName: string): Promise<string> {
    const pk = b64(invite.publicKey), known = [...this.all.values()].find(g => (g.state === 'joining' || g.state === 'open') && g.door?.pk === pk)
    if (known) return known.id
    const me = memberKeys(), g: Group = {
      id: 'join-' + randomId(), name: '', v: 0, creator: '', members: [{ pk: me.pk, name: clean(myName) }], me, asked: [], gone: [],
      state: 'joining', door: { pk, secret: b64(invite.secret), until: Date.now() + DOOR_MS, seen: [] }, unread: 0, lastAt: Date.now(),
    }
    await this.save(g)
    return g.id
  }

  /** Listens where a code leads: for people who knock, or for the answer. Runs after every change to a group. */
  private tendDoors() {
    if (!this.bus) return
    for (const g of this.all.values()) {
      const active = g.door && g.door.until > Date.now() && (g.state === 'joining' || (g.state === 'open' && !!g.door.sk && this.isCreator(g)))
      const mark = active ? g.door!.pk + g.state : ''
      if ((this.doors.get(g.id) ?? '') === mark) continue
      this.doors.set(g.id, mark)
      if (!active) { this.bus.unsubscribe('door-' + g.id); continue }
      const key = pairingKey(unb64(g.door!.secret)), topic = topicFor(key, g.state === 'joining' ? 0 : 1, 0), id = g.id
      this.bus.subscribe('door-' + id, [topic], [topic], (_t, data) => void this.inTurn(() => (this.all.get(id)?.state === 'joining' ? this.letIn(id, data) : this.answerDoor(id, data))))
    }
    for (const id of [...this.doors.keys()]) if (!this.all.has(id)) { this.bus.unsubscribe('door-' + id); this.doors.delete(id); this.patience.delete(id) }
    const waiting = [...this.all.values()].some(g => g.state === 'joining')
    if (waiting && !this.knocker) { this.knocker = setInterval(() => void this.knockAgain(), 1000); void this.knockAgain() }
    if (!waiting) { clearInterval(this.knocker); this.knocker = undefined }
  }

  private async knockAgain() {
    for (const g of [...this.all.values()]) {
      if (g.state !== 'joining' || !g.door || !g.me || g.door.full || g.door.until < Date.now() || !this.bus!.connected) continue
      const p = this.patience.get(g.id) ?? { since: Date.now(), last: 0 }, told = g.door.seen.length > 0
      this.patience.set(g.id, p)
      // Lively while someone is probably watching, then only now and then.
      if (Date.now() - p.last < (Date.now() - p.since < 30_000 ? 3000 : 20_000)) continue
      p.last = Date.now()
      const key = pairingKey(unb64(g.door.secret)), knock: Knock = { pk: g.me.pk, name: g.members[0].name, ...(told ? { again: true } : {}) }
      if (await this.bus!.publish(topicFor(key, 1, 0), seal(key, 1, knock), !told) && !told) {
        await this.inTurn(async () => { const now = this.all.get(g.id); if (now?.state === 'joining') await this.save({ ...now, door: { ...now.door!, seen: ['told'] } }) })
      }
    }
  }

  /** Creator: someone has the code. */
  private async answerDoor(id: string, data: string) {
    const g = this.all.get(id), door = g?.door
    if (!g || !door?.sk || g.state !== 'open' || door.until < Date.now()) return
    const key = pairingKey(unb64(door.secret)), x = unseal<Knock>(key, 1, data)
    if (!x || !validKey(x.pk)) return
    const inside = g.members.some(m => m.pk === x.pk), known = door.seen.includes(x.pk)
    // Old requests come back from the relays at every start; only someone still asking needs another answer.
    const root = deriveRoot(door.sk, unb64(x.pk), unb64(door.secret))
    if (x.undo) {
      if (!inside || !known || unseal(root, 1, x.undo) !== 'undo') return
      await this.publish({ ...g, v: g.v + 1, members: g.members.filter(m => m.pk !== x.pk) }, x.pk)
      return this.retire(id, x.pk)
    }
    if (known && !(inside && x.again)) return
    const answer = (w: Welcome) => this.bus!.publish(topicFor(key, 0, 0), seal(root, 0, w), !known)
    if (!inside && this.room(g) < 1) { if (x.again) await answer({ full: true }); return }
    if (!inside) {
      const member = { pk: x.pk, name: clean(x.name) }, next = { ...g, v: g.v + 1, members: [...g.members, member], door: { ...door, seen: [...door.seen, x.pk] } }
      await this.meet(next, member)
      await this.publish(next)
    }
    await answer({ id: g.id, name: g.name, by: g.members.find(m => m.pk === g.creator)! })
  }

  /** Joiner: the creator answered. From here on it is like accepting an invitation. */
  private async letIn(id: string, data: string) {
    const g = this.all.get(id)
    if (g?.state !== 'joining' || !g.me || !g.door) return
    const root = deriveRoot(g.me.sk, unb64(g.door.pk), unb64(g.door.secret)), x = unseal<Welcome>(root, 0, data)
    if (!x) return
    if ('full' in x) return this.save({ ...g, door: { ...g.door, full: true } })
    if (typeof x.id !== 'string' || !validKey(x.by?.pk)) return
    if (this.all.get(x.id)?.state === 'open') {
      // I was in this group all along, invited some other way: do not sit there twice.
      const key = pairingKey(unb64(g.door.secret))
      void this.bus!.publish(topicFor(key, 1, 0), seal(key, 1, { pk: g.me.pk, name: '', undo: seal(root, 1, 'undo') } satisfies Knock), true)
      await this.erase(id)
      this.on.entered?.(id, x.id)
      return
    }
    const by = { pk: x.by.pk, name: clean(x.by.name) }
    const real: Group = { ...g, id: x.id, name: clean(x.name), v: 0, creator: by.pk, members: [by, g.members[0]], state: 'open', door: { ...g.door, seen: [] }, lastAt: Date.now() }
    await this.save(real)
    await this.meet(real, by)
    await this.erase(id)
    this.on.entered?.(id, x.id)
  }

  // ── From the group to a private conversation ─────────────

  private privateContact(g: Group, m: Member) {
    const root = privateRoot(g.me!.sk, m.pk, g.id)
    return { id: pairId(root), name: m.name, role: g.me!.pk < m.pk ? 0 as const : 1 as const, root }
  }
  private async doPrivate(id: string, pk: string) {
    const g = this.all.get(id), m = g?.members.find(x => x.pk === pk)
    if (!g?.me || !m || pk === g.me.pk) return null
    await this.linkTo(id, pk)?.sendControl({ g: 'private' } satisfies ToMember)
    return this.privateContact(g, m)
  }

  // ── Links ────────────────────────────────────────────────

  private async meet(g: Group, m: Member) {
    if (!g.me || m.pk === g.me.pk || this.linkTo(g.id, m.pk)) return
    const root = memberRoot(g.me.sk, m.pk, g.id)
    this.connect(await this.store.addContact({ id: pairId(root), name: m.name, role: g.me.pk < m.pk ? 0 : 1, root, group: g.id, member: m.pk }))
  }

  private connect(c: Contact) {
    const group = c.group!
    const link = this.open(c, {
      state: () => this.on.changed(group),
      message: () => {},
      marks: () => { if (this.links.get(c.id)?.contact.retired) this.tidy(c.id); this.on.lines(group) },
      app: (channel, data) => { if (this.all.get(group)?.state === 'open') this.on.app(group, c.member!, channel, data) },
      sound: stream => this.on.sound?.(group, c.member!, stream),
      control: x => this.inTurn(() => this.fromMember(c, x)),
    })
    this.links.set(c.id, { link, contact: c })
    link.start()
  }

  private async publish(g: Group, extra?: string) {
    await this.save(g)
    const list: ToMember = { g: 'list', v: g.v, name: g.name, members: g.members }
    for (const pk of new Set([...this.others(g).map(m => m.pk), ...(extra ? [extra] : [])])) await this.linkTo(g.id, pk)?.sendControl(list)
  }

  private async retire(group: string, pk: string) {
    const c = this.contactOf(group, pk)
    if (!c || c.retired) return
    c.retired = Date.now()
    await this.store.patch(c.id, x => { x.retired = c.retired })
    this.tidy(c.id)
  }

  /** Drops a retired link when nothing is pending. The pause lets our own last confirmation go out. */
  private tidy(id: string) {
    const l = this.links.get(id)
    if (!l || !(l.link.idle || Date.now() - l.contact.retired! > KEEP_DAYS * 86_400_000)) return
    setTimeout(() => this.inTurn(async () => {
      if (!this.links.delete(id)) return
      l.link.stop()
      await this.store.removeContact(id)
      const g = this.all.get(l.contact.group!)
      if (g?.state === 'left' && ![...this.links.values()].some(x => x.contact.group === g.id)) await this.erase(g.id)
    }), 1500)
  }

  private async save(g: Group) {
    this.all.set(g.id, g)
    await this.store.putGroup(g)
    this.tendDoors()
    this.on.changed(g.id)
  }
  private async erase(id: string) {
    this.all.delete(id)
    await this.store.removeGroup(id)
    this.tendDoors()
    this.on.changed(id)
  }
}
