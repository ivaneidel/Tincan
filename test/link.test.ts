import 'fake-indexeddb/auto'
import { afterEach, expect, test } from 'vitest'
import { Link, TIMING, type LinkState, type Timing } from '../src/net/link'
import { hostInvite, joinInvite, type Paired } from '../src/net/pairing'
import { createInvite, open } from '../src/net/crypto'
import { Store } from '../src/net/store'
import { Cloud, type View } from './bus'

// The real timings, 40 times faster.
const fast = Object.fromEntries(Object.entries(TIMING).map(([k, v]) => [k, Array.isArray(v) ? v.map(x => x / 40) : v / 40])) as unknown as Timing
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(check: () => boolean | Promise<boolean>, what: string, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) if (await check()) return
  throw new Error('Timed out waiting for: ' + what)
}
const seeded = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }

let live: Phone[] = [], n = 0
afterEach(() => { live.forEach(p => p.link?.stop(false)); live = [] })

class Phone {
  store!: Store; link!: Link; got: string[] = []; app: unknown[] = []; state!: LinkState; id!: string
  constructor(public view: View) { live.push(this) }
  async pair(p: Paired) {
    this.store = await Store.open('t' + n++); this.id = p.id
    await this.store.addContact({ id: p.id, name: p.peerName, role: p.role, root: p.root })
  }
  async boot() {
    this.link = new Link((await this.store.contact(this.id))!, this.view, this.store, [], {
      state: s => { this.state = s }, message: m => { this.got.push(m.text) }, marks() {}, app: (_c, d) => { this.app.push(d) },
    }, fast, false)
    this.link.start()
  }
}
async function pairUp(cloud: Cloud) {
  const a = new Phone(cloud.view()), b = new Phone(cloud.view())
  const hosted = Promise.withResolvers<Paired>()
  const { invite } = hostInvite(a.view, 'Ana', hosted.resolve)
  const joined = await joinInvite(b.view, invite, 'Beto')
  await a.pair(await hosted.promise); await b.pair(joined)
  return [a, b] as const
}

test('one scan pairs both phones, with names and opposite roles', async () => {
  const [a, b] = await pairUp(new Cloud())
  const ca = (await a.store.contacts())[0], cb = (await b.store.contacts())[0]
  expect([ca.name, cb.name, ca.role, cb.role]).toEqual(['Beto', 'Ana', 0, 1])
  expect(ca.root).toEqual(cb.root)
})
test('a second scanner of the same QR is ignored', async () => {
  const cloud = new Cloud(); let count = 0
  const { invite } = hostInvite(cloud.view(), 'Ana', () => { count++ })
  await joinInvite(cloud.view(), invite, 'Beto')
  await expect(joinInvite(cloud.view(), invite, 'Eva', undefined, 200)).rejects.toThrow('timeout')
  expect(count).toBe(1)
})
test('scanning an old QR fails cleanly', async () => {
  await expect(joinInvite(new Cloud().view(), createInvite(), 'Beto', undefined, 100)).rejects.toThrow('timeout')
})
test('300 messages survive loss, repeats and reordering, in order and once', async () => {
  const cloud = new Cloud(seeded(7)); const [a, b] = await pairUp(cloud)
  Object.assign(cloud, { loss: 0.3, duplicate: 0.3, maxDelay: 30 })
  await a.boot(); await b.boot()
  const want = Array.from({ length: 150 }, (_, i) => 'm' + i)
  await Promise.all([a, b].map(async p => { for (const t of want) await p.link.send(t) }))
  await until(() => a.got.length >= 150 && b.got.length >= 150, 'all messages', 20_000)
  await until(() => a.link.confirmed === 150 && b.link.confirmed === 150, 'all confirmations', 20_000)
  expect(b.got).toEqual(want); expect(a.got).toEqual(want)
}, 45_000)
test('messages to a closed app arrive when it opens, though the sender has left', async () => {
  const cloud = new Cloud(); const [a, b] = await pairUp(cloud)
  await a.boot()
  await a.link.send('one'); await a.link.send('two')
  await until(async () => (await a.store.messages(a.id)).every(m => m.relayed), 'relay copies')
  a.link.stop(); await b.boot()
  await until(() => b.got.length === 2, 'stored messages')
  expect(b.got).toEqual(['one', 'two'])
  await a.boot(); await until(() => a.link.confirmed === 2, 'late confirmation')
})
test('messages written with no network go out later', async () => {
  const cloud = new Cloud(); const [a, b] = await pairUp(cloud)
  a.view.up = false; await a.boot(); await b.boot()
  await a.link.send('offline'); await sleep(100); expect(b.got).toEqual([])
  a.view.set(true); await until(() => b.got.length === 1, 'the message')
})
test('a message the relays lost is sent again', async () => {
  const cloud = new Cloud(); const [a, b] = await pairUp(cloud)
  await a.boot(); await a.link.send('lost'); await sleep(100); cloud.forget()
  await b.boot(); await until(() => b.got.length === 1, 'the repeat')
})
test('restarting neither loses nor repeats messages', async () => {
  const cloud = new Cloud(); const [a, b] = await pairUp(cloud)
  await a.boot(); await b.boot()
  for (let i = 0; i < 12; i++) {
    await a.link.send('r' + i)
    if (i % 3 === 0) { b.link.stop(false); await b.boot() }
    if (i % 4 === 0) { a.link.stop(false); await a.boot() }
  }
  await until(() => b.got.length >= 12, 'messages'); await sleep(200)
  expect(b.got).toEqual(Array.from({ length: 12 }, (_, i) => 'r' + i))
})
test('presence: relay when both are there, offline after a goodbye', async () => {
  const [a, b] = await pairUp(new Cloud()); await a.boot(); await b.boot()
  await until(() => a.state.route === 'relay' && b.state.route === 'relay', 'presence')
  expect(a.link.sendApp('game', { x: 1 })).toBe(true); await until(() => b.app.length === 1, 'app data')
  b.link.stop(); await until(() => a.state.route === 'offline', 'offline')
  expect(a.link.sendApp('game', 1)).toBe(false)
})
test('the relay never sees text or names', async () => {
  const cloud = new Cloud(); const [a, b] = await pairUp(cloud); await a.boot(); await b.boot()
  await a.link.send('SECRET-TEXT'); await until(() => b.got.length === 1, 'message')
  for (const p of cloud.posts) { expect(atob(p)).not.toMatch(/SECRET|Ana|Beto|"t"/); expect(open(createInvite().privateKey, 0, p)).toBeNull() }
})
