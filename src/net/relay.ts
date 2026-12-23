import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'

/** Kinds in Nostr's "regular" (stored) and "ephemeral" (forwarded, not stored) ranges. */
const STORED = 4617
const LIVE = 24617
export const KEEP_DAYS = 7
const MUTE = 10 * 60_000

/** What the rest of the code needs from a meeting point. Tests swap in an in-memory one. */
export interface Bus {
  readonly connected: number
  readonly total: number
  /** `live`: topics to hear right now. `stored`: topics to also fetch history for. */
  subscribe(key: string, live: string[], stored: string[], onData: (topic: string, data: string) => void): void
  unsubscribe(key: string): void
  /** Resolves to true once at least one relay accepted it. */
  publish(topic: string, data: string, keep: boolean): Promise<boolean>
  onStatus(fn: () => void): () => void
  /** The device woke up or changed network: check that sockets are really alive. */
  wake(): void
}

interface Sub { live: string[]; stored: string[]; onData: (topic: string, data: string) => void }

interface Socket {
  url: string
  ws: WebSocket | null
  up: boolean
  tries: number
  heard: number
  /** Refused a post; keep listening but do not post again until then. */
  mutedUntil: number
  retry?: ReturnType<typeof setTimeout>
  check?: ReturnType<typeof setTimeout>
}

function signedEvent(topic: string, content: string, keep: boolean) {
  // A new identity for every event: relays never see two posts from the same author.
  const secret = randomBytes(32)
  const pubkey = bytesToHex(schnorr.getPublicKey(secret))
  const created_at = Math.floor(Date.now() / 1000)
  const kind = keep ? STORED : LIVE
  const tags = [['t', topic]]
  if (keep) tags.push(['expiration', String(created_at + KEEP_DAYS * 86400)])
  const id = sha256(utf8ToBytes(JSON.stringify([0, pubkey, created_at, kind, tags, content])))
  return { id: bytesToHex(id), pubkey, created_at, kind, tags, content, sig: bytesToHex(schnorr.sign(id, secret)) }
}

export class RelayPool implements Bus {
  private sockets: Socket[]
  private subs = new Map<string, Sub>()
  private seen = new Set<string>()
  private waiting = new Map<string, (ok: boolean) => void>()
  private listeners = new Set<() => void>()
  private heartbeat: ReturnType<typeof setInterval>
  private closed = false

  constructor(urls: string[]) {
    this.sockets = urls.map(url => ({ url, ws: null, up: false, tries: 0, heard: 0, mutedUntil: 0 }))
    this.sockets.forEach(s => this.connect(s))
    this.heartbeat = setInterval(() => this.sockets.forEach(s => this.verify(s, 8000)), 25_000)
  }

  get connected() { return this.sockets.filter(s => s.up).length }
  get total() { return this.sockets.length }

  onStatus(fn: () => void) {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }
  private changed() { this.listeners.forEach(fn => fn()) }

  private connect(s: Socket) {
    if (this.closed) return
    clearTimeout(s.retry)
    let ws: WebSocket
    try { ws = new WebSocket(s.url) } catch { return }
    s.ws = ws
    const giveUp = setTimeout(() => ws.close(), 10_000)
    ws.onopen = () => {
      clearTimeout(giveUp)
      s.up = true
      s.tries = 0
      s.heard = Date.now()
      for (const [key, sub] of this.subs) this.request(ws, key, sub)
      this.changed()
    }
    ws.onmessage = e => {
      s.heard = Date.now()
      this.receive(e.data, s)
    }
    ws.onclose = () => {
      clearTimeout(giveUp)
      if (s.ws === ws) this.drop(s)
    }
  }

  /** Forget the socket now; a dead mobile connection can take minutes to fire `close`. */
  private drop(s: Socket) {
    const ws = s.ws
    s.ws = null
    clearTimeout(s.check)
    s.check = undefined
    if (s.up) { s.up = false; this.changed() }
    try { ws?.close() } catch { /* already closed */ }
    if (this.closed) return
    clearTimeout(s.retry)
    const delay = Math.min(30_000, 1000 * 2 ** s.tries++) * (0.7 + Math.random() * 0.6)
    s.retry = setTimeout(() => this.connect(s), delay)
  }

  private verify(s: Socket, patience: number) {
    if (!s.up || !s.ws || s.check) return
    const asked = Date.now()
    try { s.ws.send(JSON.stringify(['REQ', 'ping', { ids: ['0'.repeat(64)], limit: 1 }])) } catch { /* caught below */ }
    s.check = setTimeout(() => {
      s.check = undefined
      if (s.heard < asked) { s.tries = 0; this.drop(s) }
    }, patience)
  }

  wake() {
    for (const s of this.sockets) {
      if (s.up) this.verify(s, 2500)
      else if (!s.ws || s.ws.readyState > 1) { s.tries = 0; this.connect(s) }
    }
  }

  private request(ws: WebSocket, key: string, sub: Sub) {
    const filters: object[] = [{ kinds: [LIVE], '#t': sub.live }]
    if (sub.stored.length) filters.push({ kinds: [STORED], '#t': sub.stored })
    ws.send(JSON.stringify(['REQ', key, ...filters]))
  }

  subscribe(key: string, live: string[], stored: string[], onData: Sub['onData']) {
    const sub = { live, stored, onData }
    this.subs.set(key, sub)
    for (const s of this.sockets) if (s.up && s.ws) this.request(s.ws, key, sub)
  }

  unsubscribe(key: string) {
    if (!this.subs.delete(key)) return
    for (const s of this.sockets) if (s.up) s.ws?.send(JSON.stringify(['CLOSE', key]))
  }

  private receive(raw: unknown, s: Socket) {
    let m: unknown
    try { m = JSON.parse(String(raw)) } catch { return }
    if (!Array.isArray(m)) return
    if (m[0] === 'OK') {
      // Refusals are mostly rate limits or bans, and insisting makes those longer.
      if (!m[2] && /^(rate-limited|banned|blocked|restricted|auth-required)/.test(String(m[3]))) s.mutedUntil = Date.now() + MUTE
      this.waiting.get(m[1])?.(!!m[2])
    }
    if (m[0] !== 'EVENT') return
    const ev = m[2]
    const topic = ev?.tags?.find?.((t: string[]) => t[0] === 't')?.[1]
    if (typeof ev?.content !== 'string' || typeof topic !== 'string') return
    const sub = this.subs.get(m[1])
    if (!sub) return
    // The same post arrives once per relay. Signatures are not checked: the sealed content is what counts.
    const mark = m[1] + ev.content.slice(0, 48)
    if (this.seen.has(mark)) return
    this.seen.add(mark)
    if (this.seen.size > 5000) this.seen.delete(this.seen.values().next().value!)
    sub.onData(topic, ev.content)
  }

  publish(topic: string, data: string, keep: boolean): Promise<boolean> {
    const open = this.sockets.filter(s => s.up && s.ws?.readyState === 1)
    const willing = open.filter(s => s.mutedUntil < Date.now())
    const up = willing.length ? willing : open
    if (!up.length) return Promise.resolve(false)
    const ev = signedEvent(topic, data, keep)
    return new Promise(resolve => {
      const finish = (ok: boolean) => { clearTimeout(t); this.waiting.delete(ev.id); resolve(ok) }
      const t = setTimeout(() => finish(false), 6000)
      let refusals = 0
      this.waiting.set(ev.id, ok => { if (ok || ++refusals === up.length) finish(ok) })
      const text = JSON.stringify(['EVENT', ev])
      for (const s of up) s.ws!.send(text)
    })
  }

  close() {
    this.closed = true
    clearInterval(this.heartbeat)
    for (const s of this.sockets) { clearTimeout(s.retry); clearTimeout(s.check); s.up = false; s.ws?.close() }
  }
}
