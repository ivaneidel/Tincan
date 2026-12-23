import { expect, test } from 'vitest'
import { WebSocketServer } from 'ws'
import type { AddressInfo } from 'node:net'
import { RelayPool } from '../src/net/relay'

function relay(refuse?: string) {
  const s = new WebSocketServer({ port: 0 }); const posts: any[] = []
  s.on('connection', c => c.on('message', raw => {
    const [type, ev] = JSON.parse(String(raw))
    if (type === 'EVENT') { posts.push(ev); c.send(JSON.stringify(['OK', ev.id, !refuse, refuse ?? ''])) }
  }))
  return { s, posts, url: `ws://localhost:${(s.address() as AddressInfo).port}` }
}
async function pool(...rs: ReturnType<typeof relay>[]) {
  const p = new RelayPool(rs.map(r => r.url))
  while (p.connected < rs.length) await new Promise(r => setTimeout(r, 5))
  return { p, end: () => { p.close(); rs.forEach(r => r.s.close()) } }
}
test('one accepting relay is enough, and a refusing one is left alone afterwards', async () => {
  const good = relay(), bad = relay('banned: too many rate-limit violations'); const { p, end } = await pool(good, bad)
  expect(await p.publish('t', 'one', true)).toBe(true)
  await new Promise(r => setTimeout(r, 50))
  expect(await p.publish('t', 'two', true)).toBe(true)
  expect([good.posts.length, bad.posts.length]).toEqual([2, 1]); end()
})
test('if every relay refuses, the post fails at once instead of waiting', async () => {
  const { p, end } = await pool(relay('blocked'), relay('invalid')); const t = Date.now()
  expect(await p.publish('t', 'x', true)).toBe(false); expect(Date.now() - t).toBeLessThan(1000); end()
})
test('each post has a new author, and only messages are marked to be kept', async () => {
  const r = relay(); const { p, end } = await pool(r)
  await p.publish('t', 'x', true); await p.publish('t', 'y', false)
  expect(r.posts[0].pubkey).not.toBe(r.posts[1].pubkey)
  expect(r.posts.map(e => e.kind >= 20000)).toEqual([false, true]); expect(r.posts[0].tags[1][0]).toBe('expiration'); end()
})
