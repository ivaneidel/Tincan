// The "public internet" for tests: a small Nostr relay, a STUN server and a static file server.
// Nothing here is needed in real use.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import dgram from 'node:dgram'
import { createRequire } from 'node:module'
const { WebSocketServer } = createRequire(import.meta.url)('ws')

export function startRelay(port, host = '0.0.0.0') {
  const kept = [], log = [], clients = new Map()
  const match = (f, ev) => (!f.ids || f.ids.includes(ev.id)) && (!f.kinds || f.kinds.includes(ev.kind)) &&
    (!f['#t'] || ev.tags.some(t => t[0] === 't' && f['#t'].includes(t[1])))
  const server = http.createServer((_q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(log)) })
  const wss = new WebSocketServer({ server })
  wss.on('connection', ws => {
    const subs = new Map(); clients.set(ws, subs)
    ws.on('close', () => clients.delete(ws))
    ws.on('message', raw => {
      const [type, a, ...rest] = JSON.parse(raw)
      const say = (...m) => ws.readyState === 1 && ws.send(JSON.stringify(m))
      if (type === 'REQ') {
        subs.set(a, rest)
        for (const ev of kept) if (rest.some(f => match(f, ev))) say('EVENT', a, ev)
        say('EOSE', a)
      } else if (type === 'CLOSE') subs.delete(a)
      else if (type === 'EVENT') {
        log.push({ kind: a.kind, content: a.content })
        if (a.kind < 20000) kept.push(a)
        say('OK', a.id, true, '')
        for (const [c, ss] of clients) for (const [id, fs] of ss) if (c.readyState === 1 && fs.some(f => match(f, a))) c.send(JSON.stringify(['EVENT', id, a]))
      }
    })
  })
  return new Promise(ok => server.listen(port, host, () => ok({ log, stop: () => { wss.clients.forEach(c => c.terminate()); server.close() } })))
}

export function startStun(port) {
  const s = dgram.createSocket('udp4')
  s.on('message', (m, from) => {
    if (m.length < 20 || m.readUInt16BE(0) !== 1) return
    const out = Buffer.alloc(32)
    out.writeUInt16BE(0x0101, 0); out.writeUInt16BE(12, 2); m.copy(out, 4, 4, 20)
    out.writeUInt16BE(0x0020, 20); out.writeUInt16BE(8, 22); out[25] = 1
    out.writeUInt16BE(from.port ^ 0x2112, 26)
    from.address.split('.').forEach((b, i) => { out[28 + i] = +b ^ m[4 + i] })
    s.send(out, from.port, from.address)
  })
  return new Promise(ok => s.bind(port, () => ok(s)))
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
export function startWeb(dir, port, host = '127.0.0.1') {
  const s = http.createServer((q, r) => {
    const file = path.join(dir, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/\/$/, '/index.html'))
    fs.readFile(file, (e, data) => { if (e) { r.statusCode = 404; return r.end() } r.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream'); r.end(data) })
  })
  return new Promise(ok => s.listen(port, host, () => ok(s)))
}

if (process.argv[1]?.endsWith('infra.mjs')) {
  await startRelay(7447); await startStun(3478)
  console.log('relay ws://localhost:7447, stun localhost:3478')
}
