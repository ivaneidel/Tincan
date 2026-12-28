import type { Role } from './crypto'

export interface Contact {
  id: string
  name: string
  role: Role
  root: Uint8Array
  created: number
  /** Last number given to an outgoing message, last one the peer confirmed, last one received. */
  outSeq: number
  outAck: number
  inSeq: number
  unread: number
  lastAt: number
  /** Set on links to fellow group members; those are not contacts of their own. */
  group?: string
  member?: string
  /** Being removed: kept only until the last messages are confirmed. */
  retired?: number
}

export interface Member { pk: string; name: string }
export interface Group {
  id: string
  name: string
  /** Version of the member list. Only the creator changes it. */
  v: number
  creator: string
  members: Member[]
  me: { pk: string; sk: Uint8Array } | null
  /** Creator only: contacts invited who have not answered. */
  asked: string[]
  /** Members who said goodbye, in case an older list still names them. */
  gone: string[]
  /** invited: waiting for my answer. joining: I used a code and wait to be let in. closed: I was removed. left: I am leaving. */
  state: 'invited' | 'joining' | 'open' | 'closed' | 'left'
  /** The group's code. The creator has `sk` and lets people in; someone joining has only what the code says. */
  door?: { pk: string; secret: string; sk?: Uint8Array; until: number; /** Creator: who already used it. Joiner: that the request is waiting on the relays. */ seen: string[]; full?: boolean }
  /** The contact who invited me. */
  via?: string
  unread: number
  lastAt: number
}
/** What a group conversation shows. `to` maps each link to the number its copy got. */
export interface GroupLine { group: string; mid: string; from: string; name: string; text: string; at: number; to?: Record<string, number> }

export interface Message {
  contact: string
  dir: 'in' | 'out'
  seq: number
  at: number
  text: string
  /** Outgoing only: at least one relay has kept a copy. */
  relayed?: boolean
  /** App data for group housekeeping and group text. Never shown as is. */
  x?: unknown
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
/** Lines are ordered by time, so two in the same millisecond must not tie. */
const after = (g: Group | undefined, at: number) => Math.max(at, (g?.lastAt ?? 0) + 0.01)
const finished = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = tx.onerror = () => no(tx.error) })

export class Store {
  private constructor(private db: IDBDatabase) {}

  static async open(name = 'tincan'): Promise<Store> {
    const r = indexedDB.open(name, 2)
    r.onupgradeneeded = e => {
      if (e.oldVersion < 1) {
        r.result.createObjectStore('contacts', { keyPath: 'id' })
        r.result.createObjectStore('messages', { keyPath: ['contact', 'dir', 'seq'] })
      }
      r.result.createObjectStore('groups', { keyPath: 'id' })
      r.result.createObjectStore('lines', { keyPath: ['group', 'mid'] })
    }
    const db = await req(r)
    // Let a newer version of the app in another tab upgrade.
    db.onversionchange = () => db.close()
    return new Store(db)
  }

  contacts(): Promise<Contact[]> { return req(this.db.transaction('contacts').objectStore('contacts').getAll()) }
  contact(id: string): Promise<Contact | undefined> { return req(this.db.transaction('contacts').objectStore('contacts').get(id)) }

  async addContact(c: Pick<Contact, 'id' | 'name' | 'role' | 'root' | 'group' | 'member'>): Promise<Contact> {
    const full: Contact = { ...c, created: Date.now(), outSeq: 0, outAck: 0, inSeq: 0, unread: 0, lastAt: Date.now() }
    const tx = this.db.transaction('contacts', 'readwrite')
    tx.objectStore('contacts').put(full)
    await finished(tx)
    return full
  }

  async patch(id: string, change: (c: Contact) => void): Promise<Contact | undefined> {
    const tx = this.db.transaction('contacts', 'readwrite')
    const s = tx.objectStore('contacts')
    const c = await req<Contact | undefined>(s.get(id))
    if (c) { change(c); s.put(c) }
    await finished(tx)
    return c
  }

  async removeContact(id: string) {
    const tx = this.db.transaction(['contacts', 'messages'], 'readwrite')
    tx.objectStore('contacts').delete(id)
    tx.objectStore('messages').delete(IDBKeyRange.bound([id], [id, []]))
    await finished(tx)
  }

  /** Numbers and saves an outgoing message in one transaction, so a number is never reused. */
  async addOutgoing(id: string, text: string, x?: unknown): Promise<Message> {
    const tx = this.db.transaction(['contacts', 'messages'], 'readwrite')
    const c = await req<Contact>(tx.objectStore('contacts').get(id))
    const m: Message = { contact: id, dir: 'out', seq: ++c.outSeq, at: Date.now(), text, ...(x === undefined ? {} : { x }) }
    c.lastAt = m.at
    tx.objectStore('contacts').put(c)
    tx.objectStore('messages').put(m)
    await finished(tx)
    return m
  }

  /** Saves the next expected message; returns null if it is not the next one. */
  async addIncoming(id: string, seq: number, text: string, control = false): Promise<Message | null> {
    const tx = this.db.transaction(['contacts', 'messages'], 'readwrite')
    const c = await req<Contact | undefined>(tx.objectStore('contacts').get(id))
    let m: Message | null = null
    if (c && seq === c.inSeq + 1) {
      m = { contact: id, dir: 'in', seq, at: Date.now(), text }
      c.inSeq = seq
      if (!control) { c.unread++; c.lastAt = m.at; tx.objectStore('messages').put(m) }
      tx.objectStore('contacts').put(c)
    }
    await finished(tx)
    return m
  }

  async markRelayed(id: string, seq: number) {
    const tx = this.db.transaction('messages', 'readwrite')
    const s = tx.objectStore('messages')
    const m = await req<Message | undefined>(s.get([id, 'out', seq]))
    if (m) s.put({ ...m, relayed: true })
    await finished(tx)
  }

  outgoingAfter(id: string, seq: number): Promise<Message[]> {
    return req(this.db.transaction('messages').objectStore('messages').getAll(IDBKeyRange.bound([id, 'out', seq + 1], [id, 'out', Infinity])))
  }

  async messages(id: string): Promise<Message[]> {
    const all = await req<Message[]>(this.db.transaction('messages').objectStore('messages').getAll(IDBKeyRange.bound([id], [id, []])))
    return all.filter(m => m.x === undefined).sort((a, b) => a.at - b.at || a.seq - b.seq)
  }

  /** Confirmed app data has done its job. */
  async dropConfirmed(id: string, from: number, to: number) {
    const tx = this.db.transaction('messages', 'readwrite'), s = tx.objectStore('messages')
    for (const m of await req<Message[]>(s.getAll(IDBKeyRange.bound([id, 'out', from], [id, 'out', to])))) if (m.x !== undefined) s.delete([id, 'out', m.seq])
    await finished(tx)
  }

  // ── Groups ───────────────────────────────────────────────

  groups(): Promise<Group[]> { return req(this.db.transaction('groups').objectStore('groups').getAll()) }

  async putGroup(g: Group) {
    const tx = this.db.transaction('groups', 'readwrite')
    tx.objectStore('groups').put(g)
    await finished(tx)
  }

  async patchGroup(id: string, change: (g: Group) => void): Promise<Group | undefined> {
    const tx = this.db.transaction('groups', 'readwrite'), s = tx.objectStore('groups')
    const g = await req<Group | undefined>(s.get(id))
    if (g) { change(g); s.put(g) }
    await finished(tx)
    return g
  }

  async removeGroup(id: string) {
    const tx = this.db.transaction(['groups', 'lines'], 'readwrite')
    tx.objectStore('groups').delete(id)
    tx.objectStore('lines').delete(IDBKeyRange.bound([id], [id, []]))
    await finished(tx)
  }

  async lines(group: string): Promise<GroupLine[]> {
    const all = await req<GroupLine[]>(this.db.transaction('lines').objectStore('lines').getAll(IDBKeyRange.bound([group], [group, []])))
    return all.sort((a, b) => a.at - b.at)
  }

  /** Repeating it changes nothing, so a crash halfway through a delivery is harmless. */
  async addLine(line: GroupLine): Promise<boolean> {
    const tx = this.db.transaction(['groups', 'lines'], 'readwrite')
    const had = await req(tx.objectStore('lines').get([line.group, line.mid]))
    if (!had) {
      const g = await req<Group | undefined>(tx.objectStore('groups').get(line.group))
      const at = after(g, line.at)
      tx.objectStore('lines').put({ ...line, at })
      if (g) { g.unread++; g.lastAt = at; tx.objectStore('groups').put(g) }
    }
    await finished(tx)
    return !had
  }

  /** One group message: the line shown here and a numbered copy for every member, all or nothing. */
  async addGroupMessage(line: GroupLine, links: string[], x: unknown): Promise<Message[]> {
    const tx = this.db.transaction(['contacts', 'messages', 'groups', 'lines'], 'readwrite')
    const copies: Message[] = [], to: Record<string, number> = {}
    for (const id of links) {
      const c = await req<Contact | undefined>(tx.objectStore('contacts').get(id))
      if (!c) continue
      const m: Message = { contact: id, dir: 'out', seq: ++c.outSeq, at: line.at, text: '', x }
      tx.objectStore('contacts').put(c)
      tx.objectStore('messages').put(m)
      copies.push(m)
      to[id] = m.seq
    }
    const g = await req<Group | undefined>(tx.objectStore('groups').get(line.group)), at = after(g, line.at)
    tx.objectStore('lines').put({ ...line, at, to })
    if (g) { g.lastAt = at; tx.objectStore('groups').put(g) }
    await finished(tx)
    return copies
  }
}
