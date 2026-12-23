// Which public relays and STUN servers accept what Tincan needs? Sends random bytes only.
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import WebSocket from 'ws'
import dgram from 'node:dgram'
import dns from 'node:dns/promises'

const RELAYS = ['wss://relay.damus.io','wss://nos.lol','wss://relay.primal.net','wss://relay.nostr.band','wss://nostr.mom','wss://relay.snort.social','wss://offchain.pub','wss://nostr.oxtr.dev','wss://relay.nostr.net','wss://nostr-pub.wellorder.net','wss://relay.mostr.pub','wss://nostr.bitcoiner.social']
const STUNS = ['stun.l.google.com:19302','stun.cloudflare.com:3478','stun1.l.google.com:19302','global.stun.twilio.com:3478','stun.nextcloud.com:3478']

function event(kind, topic, content) {
  const sk = randomBytes(32), pubkey = bytesToHex(schnorr.getPublicKey(sk))
  const created_at = Math.floor(Date.now()/1000)
  const tags = [['t', topic], ['expiration', String(created_at + 600)]]
  const id = sha256(utf8ToBytes(JSON.stringify([0, pubkey, created_at, kind, tags, content])))
  return { id: bytesToHex(id), pubkey, created_at, kind, tags, content, sig: bytesToHex(schnorr.sign(id, sk)) }
}
function relay(url) {
  return new Promise(res => {
    const r = { url, open: 0, live: '-', stored: '-', readback: '-', notes: [] }, t0 = Date.now()
    const topic = bytesToHex(randomBytes(32)), content = Buffer.from(randomBytes(900)).toString('base64')
    const eph = event(24617, topic, content), sto = event(4617, topic, content)
    const done = () => { try { a.terminate(); b.terminate() } catch {} ; res(r) }
    setTimeout(done, 9000)
    const a = new WebSocket(url), b = new WebSocket(url)
    let sent = 0
    a.on('error', e => r.notes.push(e.message.slice(0,60))); b.on('error', () => {})
    a.on('open', () => { r.open = Date.now()-t0; a.send(JSON.stringify(['REQ','s',{kinds:[24617,4617],'#t':[topic]}])) })
    a.on('message', m => { const d = JSON.parse(m)
      if (d[0]==='EVENT') { if (d[2].id===eph.id) r.live = Date.now()-sent+'ms' }
      else if (d[0]==='EOSE' && !sent) { const go = () => { sent = Date.now(); b.send(JSON.stringify(['EVENT',eph])); b.send(JSON.stringify(['EVENT',sto])) }; b.readyState===1 ? go() : b.on('open', go) }
      else if (d[0]!=='EOSE') r.notes.push(JSON.stringify(d).slice(0,120)) })
    b.on('message', m => { const d = JSON.parse(m)
      if (d[0]==='OK' && d[1]===sto.id) { r.stored = d[2]?'ok':'NO '+d[3]; setTimeout(() => b.send(JSON.stringify(['REQ','r',{kinds:[4617],'#t':[topic]}])), 1200) }
      if (d[0]==='OK' && d[1]===eph.id && !d[2]) r.notes.push('eph '+d[3])
      if (d[0]==='EVENT' && d[2].id===sto.id) r.readback = 'yes' })
  })
}
function stun(sock, host, port) {
  return new Promise(res => {
    const id = randomBytes(12), q = Buffer.concat([Buffer.from([0,1,0,0,0x21,0x12,0xa4,0x42]), id])
    const h = m => { if (!m.subarray(8,20).equals(Buffer.from(id))) return
      for (let o=20;o<m.length;) { const t=m.readUInt16BE(o), l=m.readUInt16BE(o+2); if (t===0x20) { sock.off('message',h); return res(m.readUInt16BE(o+6)^0x2112) } o+=4+l+((4-l%4)%4) } }
    sock.on('message', h); sock.send(q, port, host); setTimeout(() => sock.send(q, port, host), 700); setTimeout(() => { sock.off('message',h); res(null) }, 3000)
  })
}
const sock = dgram.createSocket('udp4'); await new Promise(r => sock.bind(0, r))
const [rs, ss] = await Promise.all([Promise.all(RELAYS.map(relay)), Promise.all(STUNS.map(async s => { const [h,p]=s.split(':'); try { const ip=(await dns.resolve4(h))[0]; return [s, await stun(sock, ip, +p)] } catch (e) { return [s, e.code] } }))])
console.table(rs.map(r => ({ ...r, notes: r.notes.join(' | ') })))
console.log('local port', sock.address().port, 'public port seen by each STUN server:', ss); sock.close(); process.exit()
