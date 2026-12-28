import 'fake-indexeddb/auto'
import { afterEach, expect, test } from 'vitest'
import { b64, createInvite, decodeInvite, deriveRoot, pairId, safetyCode, unb64, type Role } from '../src/net/crypto'
import { Groups, MAX_GROUP } from '../src/net/groups'
import { Link, TIMING, type Timing } from '../src/net/link'
import { Store } from '../src/net/store'
import { Cloud } from './bus'

const fast = Object.fromEntries(Object.entries(TIMING).map(([k, v]) => [k, Array.isArray(v) ? v.map(x => x / 40) : v / 40])) as unknown as Timing
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(check: () => boolean | Promise<boolean>, what: string, ms = 12_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) if (await check()) return
  throw new Error('Timed out waiting for: ' + what)
}
const seeded = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
let live: Phone[] = [], n = 0
afterEach(() => { live.forEach(p => p.off()); live = [] })

class Phone {
  view; store!: Store; groups!: Groups; links = new Map<string, Link>(); entered = ''; asked: string[] = []; ids = new Map<string, string>()
  constructor(readonly name: string, cloud: Cloud) { this.view = cloud.view(); live.push(this) }
  async init() { this.store = await Store.open('g' + n++); await this.on(); return this }
  async on() {
    this.view.up = true
    this.groups = new Groups(this.store, (c, on) => new Link(c, this.view, this.store, [], on, fast, false),
      (id, x) => this.links.get(id)!.sendControl(x), { changed() {}, lines() {}, app() {}, entered: (_w, id) => { this.entered = id }, contact: c => { this.asked.push(c.id); if (!this.links.has(c.id)) void this.store.addContact(c).then(x => this.openContact(x)) } }, this.view)
    for (const c of await this.store.contacts()) if (!c.group) this.openContact(c)
    await this.groups.load()
  }
  openContact(c: any) {
    const l = new Link(c, this.view, this.store, [], { state() {}, message() {}, marks() {}, app() {}, control: x => this.groups.fromContact(c.id, x) }, fast, false)
    this.links.set(c.id, l); l.start()
  }
  off() { this.groups?.stop(); this.links.forEach(l => l.stop(false)); this.groups?.everyLink().forEach(l => l.stop(false)); this.links.clear(); this.view.up = false }
  get g() { return this.groups.visible()[0] }
  names() { return this.g?.members.map(m => m.name).sort().join() }
  async texts() { return (await this.store.lines(this.g.id)).map(l => l.text) }
}
async function befriend(a: Phone, b: Phone) {
  const x = createInvite(), y = createInvite(), root = deriveRoot(x.privateKey, y.publicKey, x.secret), id = pairId(root)
  for (const [p, q, role] of [[a, b, 0], [b, a, 1]] as [Phone, Phone, Role][]) { p.openContact(await p.store.addContact({ id, name: q.name, role, root })); p.ids.set(q.name, id) }
}
/** The first phone knows everyone; the others have never met. */
async function party(names: string[], cloud: Cloud) {
  const ps = await Promise.all(names.map(x => new Phone(x, cloud).init()))
  for (const p of ps.slice(1)) await befriend(ps[0], p)
  return ps
}
async function form(ps: Phone[]) {
  await ps[0].groups.create('Asado', ps[0].name, ps.slice(1).map(p => ps[0].ids.get(p.name)!))
  await until(() => ps.slice(1).every(p => p.g?.state === 'invited'), 'invitations')
  await Promise.all(ps.slice(1).map(p => p.groups.accept(p.g.id, p.name)))
  const all = ps.map(p => p.name).sort().join()
  await until(() => ps.every(p => p.names() === all), 'the same list everywhere')
}

test('strangers introduced by a common contact can talk, with a key the introducer lacks', async () => {
  const cloud = new Cloud(), [a, b, c] = await party(['Ana', 'Beto', 'Caro'], cloud); await form([a, b, c])
  const pk = (p: Phone) => p.g.me!.pk
  const bc = b.groups.contactOf(b.g.id, pk(c))!, cb = c.groups.contactOf(c.g.id, pk(b))!
  expect(bc.root).toEqual(cb.root); expect(safetyCode(bc.root)).toBe(safetyCode(cb.root)); expect(bc.role + cb.role).toBe(1)
  expect((await a.store.contacts()).some(x => b64(x.root) === b64(bc.root))).toBe(false)
  await Promise.all([a.groups.say(a.g.id, 'hola'), b.groups.say(b.g.id, 'buenas'), c.groups.say(c.g.id, 'que tal')])
  for (const p of [a, b, c]) await until(async () => (await p.texts()).length === 3, p.name + ' has all three')
  const line = (await b.store.lines(b.g.id)).find(l => l.text === 'que tal')!; expect(line.name).toBe('Caro')
  await until(async () => { const l = (await a.store.lines(a.g.id)).find(x => x.text === 'hola')!; const x = a.groups.progress(l); return x.total === 2 && x.delivered === 2 }, 'delivery count')
  for (const post of cloud.posts) expect(atob(post)).not.toMatch(/hola|Asado|Caro/)
})
test(`${MAX_GROUP} people accept at once on a bad network, and nobody misses or repeats a message`, async () => {
  const cloud = new Cloud(seeded(4)), ps = await party(['A', 'B', 'C', 'D', 'E', 'F'], cloud)
  Object.assign(cloud, { loss: 0.2, duplicate: 0.2, maxDelay: 20 }); await form(ps)
  await Promise.all(ps.map(async p => { for (let i = 0; i < 8; i++) await p.groups.say(p.g.id, p.name + i) }))
  for (const p of ps) await until(async () => (await p.texts()).length >= 48, p.name + ' has all 48', 25_000)
  for (const p of ps) { const t = await p.texts(); expect(new Set(t).size).toBe(48); expect(t.length).toBe(48); for (const q of ps) expect(t.filter(x => x[0] === q.name)).toEqual(Array.from({ length: 8 }, (_, i) => q.name + i)) }
  const more = await new Phone('G', cloud).init(); await befriend(ps[0], more)
  await ps[0].groups.invite(ps[0].g.id, [ps[0].ids.get('G')!]); await sleep(300); expect(more.g).toBeUndefined()
}, 60_000)
test('someone away gets the invitation and later messages on return', async () => {
  const [a, b, c] = await party(['Ana', 'Beto', 'Caro'], new Cloud()); await form([a, b])
  await a.groups.invite(a.g.id, [a.ids.get('Caro')!]); await until(() => c.g?.state === 'invited', 'invite'); await c.groups.accept(c.g.id, 'Caro')
  await until(() => b.names() === 'Ana,Beto,Caro' && c.names() === 'Ana,Beto,Caro', 'list'); c.off()
  await b.groups.say(b.g.id, 'uno'); await a.groups.say(a.g.id, 'dos'); await sleep(200); b.off(); a.off()
  await c.on(); await until(async () => (await c.texts()).length === 2, 'both messages though everyone else left'); expect(c.g.unread).toBeGreaterThanOrEqual(2)
})
test('leaving, being removed, and declining', async () => {
  const ps = await party(['Ana', 'Beto', 'Caro', 'Dani'], new Cloud()), [a, b, c, d] = ps; await form([a, b, c])
  await a.groups.invite(a.g.id, [a.ids.get('Dani')!]); await until(() => d.g?.state === 'invited', 'invite'); await d.groups.decline(d.g.id)
  await until(() => a.g.asked.length === 0, 'refusal'); expect(d.g).toBeUndefined()
  await b.groups.leave(b.g.id); expect(b.g).toBeUndefined()
  await until(() => a.names() === 'Ana,Caro' && c.names() === 'Ana,Caro', 'Beto is gone')
  await until(async () => !(await b.store.groups()).length && (await b.store.contacts()).length === 1, 'nothing left behind on his phone')
  await a.groups.remove(a.g.id, c.g.me!.pk); await until(() => c.g.state === 'closed', 'Caro knows'); expect(a.names()).toBe('Ana')
  await a.groups.say(a.g.id, 'secret'); await sleep(200); expect(await c.texts()).not.toContain('secret')
})
test('the group goes on without its creator', async () => {
  const [a, b, c] = await party(['Ana', 'Beto', 'Caro'], new Cloud()); await form([a, b, c])
  await a.groups.leave(a.g.id); await until(() => b.names() === 'Beto,Caro' && c.names() === 'Beto,Caro', 'Ana is gone')
  await b.groups.say(b.g.id, 'still here'); await until(async () => (await c.texts()).includes('still here'), 'message')
})
test('only the creator can change the list, and bad data is ignored', async () => {
  const [a, b, c] = await party(['Ana', 'Beto', 'Caro'], new Cloud()); await form([a, b, c])
  const to = b.groups.linkTo(b.g.id, c.g.me!.pk)!
  await to.sendControl({ g: 'list', v: 99, name: 'Hacked', members: [] }); for (const x of [null, 5, {}, { g: 'list', v: 100 }, { g: 'say' }]) await to.sendControl(x)
  await b.links.get(a === a ? [...b.links.keys()][0] : '')!.sendControl({ g: 'invite', id: 'x', by: { pk: 'nope' } })
  await b.groups.say(b.g.id, 'after'); await until(async () => (await c.texts()).includes('after'), 'later message still arrives')
  expect([c.g.name, c.g.state, c.names()]).toEqual(['Asado', 'open', 'Ana,Beto,Caro']); expect(a.groups.visible().length).toBe(1)
})
test('a restart keeps the group, and greetings to the absent slow down', async () => {
  const cloud = new Cloud(), [a, b, c] = await party(['Ana', 'Beto', 'Caro'], cloud); await form([a, b, c])
  await a.groups.say(a.g.id, 'before'); await until(async () => (await b.texts()).length === 1, 'message'); b.off(); c.off(); a.off(); await a.on()
  expect(a.names()).toBe('Ana,Beto,Caro'); expect(await a.texts()).toEqual(['before'])
  await sleep(3000); const before = cloud.posts.length; await sleep(4000)
  // 4 links for 4 s at the old pace would be 32 greetings.
  expect(cloud.posts.length - before).toBeLessThan(12)
  await b.on(); await until(() => a.groups.linkTo(a.g.id, b.g.me!.pk)!.route === 'relay', 'B is noticed at once on return', 1500)
}, 20_000)
test('contacts and messages from the previous version survive the upgrade', async () => {
  const name = 'old' + n++, root = unb64(b64(createInvite().publicKey))
  await new Promise<void>(ok => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => { r.result.createObjectStore('contacts', { keyPath: 'id' }); r.result.createObjectStore('messages', { keyPath: ['contact', 'dir', 'seq'] }) }
    r.onsuccess = () => { const tx = r.result.transaction(['contacts', 'messages'], 'readwrite'); tx.objectStore('contacts').put({ id: 'c', name: 'Beto', role: 0, root, created: 1, outSeq: 1, outAck: 0, inSeq: 1, unread: 1, lastAt: 1 }); tx.objectStore('messages').put({ contact: 'c', dir: 'out', seq: 1, at: 1, text: 'hola' }); tx.objectStore('messages').put({ contact: 'c', dir: 'in', seq: 1, at: 2, text: 'chau' }); tx.oncomplete = () => { r.result.close(); ok() } } })
  const s = await Store.open(name)
  expect((await s.contacts())[0]).toMatchObject({ name: 'Beto', outSeq: 1, unread: 1 }); expect((await s.messages('c')).map(m => m.text)).toEqual(['hola', 'chau']); expect(await s.groups()).toEqual([])
})

const door = async (p: Phone) => decodeInvite((await p.groups.openDoor(p.g.id))!)!
test('strangers join with one code, and all end up connected to each other', async () => {
  const cloud = new Cloud(seeded(8)), ps = await Promise.all(['Ana', 'Beto', 'Caro', 'Dani'].map(x => new Phone(x, cloud).init())), [a, b, c, d] = ps
  Object.assign(cloud, { loss: 0.15, duplicate: 0.2, maxDelay: 20 })
  await a.groups.create('Asado', 'Ana', []); const code = await door(a); expect(code.group).toBe(true)
  await Promise.all([b, c, d].map(p => p.groups.knock(code, p.name)))
  await until(() => ps.every(p => p.g?.state === 'open' && p.names() === 'Ana,Beto,Caro,Dani'), 'everyone in', 25_000)
  for (const p of ps) expect((await p.store.contacts()).filter(x => !x.group).length).toBe(0)
  await d.groups.say(d.g.id, 'hola a todos'); for (const p of ps) await until(async () => (await p.texts()).includes('hola a todos'), p.name)
  expect(b.entered).toBe(a.g.id); for (const post of cloud.posts) expect(atob(post)).not.toMatch(/Asado|Beto/)
}, 40_000)
test('a link works though the two are never online together', async () => {
  const cloud = new Cloud(), a = await new Phone('Ana', cloud).init(), b = await new Phone('Beto', cloud).init()
  await a.groups.create('Asado', 'Ana', []); const code = await door(a); a.off()
  await b.groups.knock(code, 'Beto'); await until(() => cloud.posts.length > 0, 'the request is left'); await sleep(100); expect(b.g.state).toBe('joining'); b.off()
  await a.on(); await until(() => a.names() === 'Ana,Beto', 'Ana lets him in'); await sleep(200); a.off()
  await b.on(); await until(() => b.g?.state === 'open' && b.names() === 'Ana,Beto', 'Beto finds out')
})
test('a full group says so, and turning the code off or putting someone out ends it', async () => {
  const cloud = new Cloud(), ps = await Promise.all(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(x => new Phone(x, cloud).init())), a = ps[0]
  await a.groups.create('Asado', 'A', []); const code = await door(a)
  await Promise.all(ps.slice(1, 6).map(p => p.groups.knock(code, p.name))); await until(() => a.g.members.length === MAX_GROUP, 'six in')
  await ps[6].groups.knock(code, 'G'); await until(() => !!ps[6].g.door?.full, 'full'); expect(a.g.members.length).toBe(MAX_GROUP)
  await until(() => ps[1].g?.state === 'open', 'B in'); await a.groups.remove(a.g.id, ps[1].g.me!.pk); expect(a.groups.codeOf(a.g)).toBeNull()
  await ps[7].groups.knock(code, 'H'); await sleep(600); expect(a.g.members.length).toBe(5); expect(ps[7].g.state).toBe('joining')
  await a.groups.closeDoor(a.g.id); expect((await door(a)).publicKey).not.toEqual(code.publicKey)
}, 30_000)
test('old requests let nobody back in after they left', async () => {
  const cloud = new Cloud(), a = await new Phone('Ana', cloud).init(), b = await new Phone('Beto', cloud).init()
  await a.groups.create('Asado', 'Ana', []); await b.groups.knock(await door(a), 'Beto'); await until(() => b.names() === 'Ana,Beto', 'in')
  await b.groups.leave(b.g.id); await until(() => a.names() === 'Ana', 'gone'); a.off(); await a.on(); await sleep(500); expect(a.names()).toBe('Ana')
})
test('two members can write privately, without anything from the creator', async () => {
  const cloud = new Cloud(), [a, b, c] = await Promise.all(['Ana', 'Beto', 'Caro'].map(x => new Phone(x, cloud).init()))
  await a.groups.create('Asado', 'Ana', []); const code = await door(a); await Promise.all([b, c].map(p => p.groups.knock(code, p.name))); await until(() => [a, b, c].every(p => p.names() === 'Ana,Beto,Caro'), 'in')
  const x = (await b.groups.writePrivately(b.g.id, c.g.me!.pk))!; b.openContact(await b.store.addContact(x)); await until(() => c.asked.includes(x.id), 'Caro gets it')
  await b.links.get(x.id)!.send('solo para vos'); await until(async () => (await c.store.messages(x.id)).some(m => m.text === 'solo para vos'), 'private message')
  expect(await a.texts()).toEqual([]); expect(await c.texts()).toEqual([]); expect(a.links.has(x.id)).toBe(false)
})
test('using a code twice, or when already inside, never seats anyone twice', async () => {
  const cloud = new Cloud(), [a, b, c] = await party(['Ana', 'Beto', 'Caro'], cloud); await form([a, b]); const code = await door(a)
  expect(await a.groups.knock(code, 'Ana')).toBe(a.g.id)
  await b.groups.knock(code, 'Beto'); await until(() => b.groups.visible().length === 1 && b.g.state === 'open', 'the request is dropped'); await until(() => a.names() === 'Ana,Beto' && a.g.v > 3, 'one Beto only'); await until(() => b.names() === 'Ana,Beto', 'he agrees')
  await c.groups.knock(code, 'Caro'); await until(() => c.names() === 'Ana,Beto,Caro', 'Caro in'); expect(await c.groups.knock(code, 'Caro')).toBe(a.g.id); await sleep(300); expect(a.names()).toBe('Ana,Beto,Caro')
  a.off(); await a.on(); await sleep(500); expect(a.names()).toBe('Ana,Beto,Caro')
})
