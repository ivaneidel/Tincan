import { Conn, type PathInfo } from './conn'
import { dayOf, open, other, randomId, seal, topicFor, type Role } from './crypto'
import { KEEP_DAYS, type Bus } from './relay'
import type { Contact, Message, Store } from './store'

export type Route = 'direct' | 'relay' | 'offline'

export interface LinkState {
  route: Route
  /** A direct connection is being attempted right now. */
  trying: boolean
  path: PathInfo | null
  rtt: number | null
}

export interface LinkEvents {
  state(s: LinkState): void
  /** A message from the peer, in order and exactly once. */
  message(m: Message): void
  /** Delivery marks changed, or a message was queued. */
  marks(): void
  /** Data another feature (a game) sent on a named channel. Not saved, not retried. */
  app(channel: string, data: unknown, fast: boolean): void
  /** Group data, delivered like a message. Runs before it is confirmed and may run twice after a crash. */
  control?(x: unknown): Promise<void>
  /** Sound from the peer, on a new direct line. */
  sound?(stream: MediaStream): void
}

export const TIMING = {
  tick: 1000,
  hello: 20_000,
  /** Several relays connect at about the same moment; one greeting should cover them. */
  settle: 600,
  peerFresh: 50_000,
  ping: 4000,
  silence: 10_000,
  probe: 2500,
  attempt: 15_000,
  backoff: [2000, 6000, 15_000, 30_000, 60_000, 120_000],
  retrySend: 4000,
  gap: 8000,
}
export type Timing = typeof TIMING

type Wire =
  | { t: 'hi'; sid: string; boot: number; net: number; ack: number; direct: boolean; re?: boolean }
  | { t: 'bye'; sid: string }
  | { t: 'offer'; to: string; id: string; n: number; sdp: string }
  | { t: 'answer'; to: string; id: string; sdp: string }
  | { t: 'cand'; to: string; id: string; list: RTCIceCandidateInit[] }
  | { t: 'msg'; seq: number; text: string; x?: unknown }
  | { t: 'ack'; ack: number }
  | { t: 'app'; ch: string; d: unknown }
  | { t: 'ping'; x: number }
  | { t: 'pong'; x: number }

export const MAX_TEXT = 4000

/**
 * Everything between this phone and one contact. Prefers a direct connection, falls back to
 * encrypted posts on the relays, and keeps each message until the other side confirms it.
 */
export class Link {
  readonly id: string
  private role: Role
  private root: Uint8Array
  private sid = randomId()
  private boot = Date.now()
  private net = 0

  private peerSid = ''
  private peerBoot = 0
  private peerNet = 0
  private peerSeen = 0

  private direct: Conn | null = null
  private mic: MediaStreamTrack | null = null
  private attempt: Conn | null = null
  private lastOffer = 0
  private early = new Map<string, RTCIceCandidateInit[]>()
  private failures = 0
  private nextTry = 0
  private probeBy = 0

  private outSeq: number
  private outAck: number
  private inSeq: number
  private held = new Map<number, { text: string; x?: unknown }>()
  private gapSince = 0
  private nextSend = 0

  private lastHello = 0
  /** Greetings in a row without any sign of the peer. */
  private unanswered = 0
  private handedUpTo = 0
  private lastPing = 0
  private lastTick = Date.now()
  private day = -1
  private path: PathInfo | null = null
  private rtt: number | null = null
  private shown = ''
  private stopped = false
  private timer?: ReturnType<typeof setInterval>
  private ackTimer?: ReturnType<typeof setTimeout>
  private helloTimer?: ReturnType<typeof setTimeout>
  private offStatus?: () => void
  private incoming: Promise<void> = Promise.resolve()
  private flushing = false
  private flushAgain = false
  private wasConnected = 0

  constructor(
    contact: Contact,
    private bus: Bus,
    private store: Store,
    private stun: string[],
    private on: LinkEvents,
    private time: Timing = TIMING,
    private canDirect = typeof RTCPeerConnection !== 'undefined',
  ) {
    this.id = contact.id
    this.role = contact.role
    this.root = contact.root
    this.outSeq = contact.outSeq
    this.outAck = contact.outAck
    this.inSeq = contact.inSeq
  }

  start() {
    this.listen()
    this.wasConnected = this.bus.connected
    this.offStatus = this.bus.onStatus(() => {
      // Every relay that comes up may be the only one the peer can reach, so greet on each.
      if (this.bus.connected > this.wasConnected) this.helloSoon()
      this.wasConnected = this.bus.connected
      this.refresh()
    })
    this.timer = setInterval(() => this.tick(), this.time.tick)
    this.refresh()
    this.hello()
    void this.flush()
  }

  stop(sayBye = true) {
    if (this.stopped) return
    if (sayBye) this.bye()
    this.stopped = true
    clearInterval(this.timer); clearTimeout(this.ackTimer); clearTimeout(this.helloTimer)
    this.offStatus?.()
    this.bus.unsubscribe(this.id)
    this.attempt?.close(); this.direct?.close()
  }

  /** Tell the peer at once instead of letting it find out by silence. */
  bye() {
    const msg: Wire = { t: 'bye', sid: this.sid }
    this.direct?.send(JSON.stringify(msg))
    this.post(msg)
  }

  // ── What the app uses ────────────────────────────────────

  async send(text: string): Promise<Message> {
    const m = await this.store.addOutgoing(this.id, text.slice(0, MAX_TEXT))
    this.added(m.seq)
    return m
  }
  async sendControl(x: unknown): Promise<void> { this.added((await this.store.addOutgoing(this.id, '', x)).seq) }

  /** Something was queued in the store. */
  added(seq: number) {
    this.outSeq = Math.max(this.outSeq, seq)
    this.on.marks()
    void this.flush()
  }

  /** Reliable but not saved: turn-based game state. Uses the relays when there is no direct path. */
  sendApp(ch: string, d: unknown): boolean {
    const msg: Wire = { t: 'app', ch, d }
    if (this.direct) return this.direct.send(JSON.stringify(msg))
    if (this.route !== 'relay') return false
    this.post(msg)
    return true
  }

  /** Newest-wins data such as a paddle position. Direct only; lost packets stay lost. */
  sendFast(ch: string, d: unknown): boolean {
    return this.direct?.sendFast(JSON.stringify({ ch, d })) ?? false
  }

  /** Live voice, on the direct line only. `null` stops it. Survives a reconnection in the middle of a sentence. */
  speak(track: MediaStreamTrack | null) { this.mic = track; this.direct?.speak(track) }
  get canHear() { return !!this.direct?.canHear }

  get confirmed() { return this.outAck }
  /** Everything up to here is confirmed, or at least kept by a relay. A direct line may be dead without knowing it. */
  get handed() { return Math.max(this.outAck, this.handedUpTo) }
  get idle() { return this.outAck >= this.outSeq }

  get route(): Route {
    if (this.direct) return 'direct'
    return this.bus.connected && Date.now() - this.peerSeen < this.time.peerFresh ? 'relay' : 'offline'
  }

  get state(): LinkState {
    return { route: this.route, trying: !!this.attempt, path: this.direct ? this.path : null, rtt: this.direct ? this.rtt : null }
  }

  /** The device woke up or its network changed: nothing known about the connection can be trusted. */
  wake(networkChanged: boolean) {
    if (this.stopped) return
    if (networkChanged) this.net++
    this.unanswered = 0
    this.failures = 0
    this.nextTry = 0
    if (this.direct) this.probe()
    this.helloSoon()
  }

  // ── Relay side ───────────────────────────────────────────

  private listen() {
    this.day = dayOf(Date.now())
    const from = other(this.role)
    // One day of slack either way covers midnight and clocks that disagree a little.
    const days = (first: number, last: number) =>
      Array.from({ length: last - first + 1 }, (_, i) => topicFor(this.root, from, this.day + first + i))
    this.bus.subscribe(this.id, days(-1, 1), days(-KEEP_DAYS, 1), (_topic, data) => {
      const msg = open<Wire>(this.root, from, data)
      if (msg && !this.stopped) this.receive(msg, false)
    })
  }

  private post(msg: Wire, keep = false) {
    return this.bus.publish(topicFor(this.root, this.role, dayOf(Date.now())), seal(this.root, this.role, msg), keep)
  }

  private greeting(re = false): Wire {
    return { t: 'hi', sid: this.sid, boot: this.boot, net: this.net, ack: this.inSeq, direct: !!this.direct, re }
  }
  private hello(re = false) {
    this.lastHello = Date.now()
    this.unanswered++
    if (this.bus.connected) void this.post(this.greeting(re))
  }
  /** Someone who is away greets us on return, so keep asking less and less. Relays punish chatter. */
  private get helloEvery() { return this.time.hello * 2 ** Math.max(0, Math.min(4, this.unanswered - 3)) }
  private helloSoon() {
    this.helloTimer ??= setTimeout(() => { this.helloTimer = undefined; this.hello() }, this.time.settle)
  }

  // ── Incoming ─────────────────────────────────────────────

  private receive(msg: Wire, viaDirect: boolean) {
    // Stored messages may be days old, so they say nothing about the peer being there now.
    if (msg.t !== 'msg' && msg.t !== 'bye') { this.peerSeen = Date.now(); this.unanswered = 0 }
    switch (msg.t) {
      case 'hi': return this.onHello(msg, viaDirect)
      case 'bye':
        if (msg.sid !== this.peerSid) return
        this.peerSeen = 0
        this.attempt?.close()
        this.direct?.close()
        return this.refresh()
      case 'offer': return this.onOffer(msg)
      case 'answer':
        if (msg.to === this.sid && this.attempt?.id === msg.id) this.attempt.accept(msg.sdp).catch(() => this.attempt?.close())
        return
      case 'cand':
        if (msg.to !== this.sid) return
        if (this.attempt?.id === msg.id) this.attempt.candidates(msg.list)
        else {
          this.early.set(msg.id, [...(this.early.get(msg.id) ?? []), ...msg.list])
          if (this.early.size > 4) this.early.delete(this.early.keys().next().value!)
        }
        return
      case 'msg': return this.onMessage(msg.seq, msg.text, msg.x)
      case 'ack': return this.onAck(msg.ack)
      case 'app': return this.on.app(msg.ch, msg.d, false)
      case 'ping': this.direct?.send(JSON.stringify({ t: 'pong', x: msg.x } satisfies Wire)); return
      case 'pong':
        this.rtt = Date.now() - msg.x
        return this.refresh()
    }
  }

  private onHello(m: Extract<Wire, { t: 'hi' }>, viaDirect: boolean) {
    if (m.boot < this.peerBoot) return
    const isNew = m.sid !== this.peerSid
    if (isNew) {
      // The other app restarted; whatever we had with the old one is gone.
      if (this.peerSid && !viaDirect) { this.direct?.close(); this.attempt?.close() }
      this.peerSid = m.sid
      this.peerBoot = m.boot
      this.peerNet = m.net
      this.failures = 0
      this.nextTry = 0
    } else if (m.net !== this.peerNet) {
      this.peerNet = m.net
      this.failures = 0
      this.nextTry = 0
    }
    this.onAck(m.ack)
    if (m.ack < this.outSeq) this.gapSince ||= Date.now()
    if (!viaDirect) {
      // Answer only if our last greeting may have been missed. Relays punish chatter.
      if (!m.re && (isNew || Date.now() - this.lastHello > this.time.settle * 3)) this.hello(true)
      if (this.direct && !m.direct && Date.now() - this.direct.born > 5000) this.probe()
    }
    this.refresh()
    this.tryDirect()
  }

  private onMessage(seq: number, text: string, x?: unknown) {
    if (!Number.isSafeInteger(seq) || typeof text !== 'string') return
    this.incoming = this.incoming.then(async () => {
      if (seq > this.inSeq && this.held.size < 500) this.held.set(seq, { text: text.slice(0, MAX_TEXT), x })
      for (let next = this.held.get(this.inSeq + 1); next !== undefined; next = this.held.get(this.inSeq + 1)) {
        if (next.x !== undefined) await this.on.control?.(next.x)
        const saved = await this.store.addIncoming(this.id, this.inSeq + 1, next.text, next.x !== undefined)
        this.held.delete(this.inSeq + 1)
        this.inSeq++
        if (saved && next.x === undefined) this.on.message(saved)
      }
      // Confirm duplicates too: a repeat means the sender missed the last confirmation.
      this.ackTimer ??= setTimeout(() => {
        this.ackTimer = undefined
        const ack: Wire = { t: 'ack', ack: this.inSeq }
        if (!this.direct?.send(JSON.stringify(ack))) void this.post(ack)
      }, 120)
    }).catch(err => console.error('Could not save a message', err))
  }

  private onAck(ack: number) {
    if (!Number.isSafeInteger(ack)) return
    ack = Math.min(ack, this.outSeq)
    if (ack >= this.outSeq) this.gapSince = 0
    if (ack <= this.outAck) return
    const before = this.outAck
    this.outAck = ack
    if (this.gapSince) this.gapSince = Date.now()
    void this.store.patch(this.id, c => { c.outAck = Math.max(c.outAck, ack) }).then(() => this.store.dropConfirmed(this.id, before + 1, ack)).then(() => this.on.marks())
  }

  // ── Outgoing ─────────────────────────────────────────────

  private async flush(repeat = false) {
    if (this.flushing) { this.flushAgain = true; return }
    this.flushing = true
    try {
      do {
        this.flushAgain = false
        const conn = this.direct
        if (conn) {
          for (const m of await this.store.outgoingAfter(this.id, Math.max(this.outAck, conn.sentUpTo))) {
            if (!conn.send(JSON.stringify({ t: 'msg', seq: m.seq, text: m.text, x: m.x } satisfies Wire))) break
            conn.sentUpTo = m.seq
          }
        } else if (this.bus.connected) {
          for (const m of await this.store.outgoingAfter(this.id, this.outAck)) {
            if (this.direct || this.stopped) { this.flushAgain = !this.stopped; break }
            if (m.relayed) this.handedUpTo = Math.max(this.handedUpTo, m.seq)
            if ((m.relayed && !repeat) || m.seq <= this.outAck) continue
            if (!await this.post({ t: 'msg', seq: m.seq, text: m.text, x: m.x }, true)) break
            this.handedUpTo = Math.max(this.handedUpTo, m.seq)
            await this.store.markRelayed(this.id, m.seq)
            this.on.marks()
          }
        }
        repeat = false
      } while (this.flushAgain && !this.stopped)
    } finally {
      this.flushing = false
      this.nextSend = Date.now() + this.time.retrySend
    }
  }

  // ── Direct connection ────────────────────────────────────

  private tryDirect() {
    if (this.role !== 0 || !this.canDirect || this.stopped || this.direct || this.attempt) return
    if (!this.peerSid || this.route !== 'relay' || Date.now() < this.nextTry) return
    const n = this.lastOffer = Math.max(Date.now(), this.lastOffer + 1)
    const conn = this.connect(randomId(), n)
    conn.offer().catch(() => conn.close())
  }

  private onOffer(m: Extract<Wire, { t: 'offer' }>) {
    if (this.role !== 1 || !this.canDirect || m.to !== this.sid || m.n <= this.lastOffer) return
    this.lastOffer = m.n
    this.attempt?.close()
    this.direct?.close()
    const conn = this.connect(m.id, m.n)
    conn.candidates(this.early.get(m.id) ?? [])
    this.early.delete(m.id)
    conn.answer(m.sdp).catch(() => conn.close())
  }

  private connect(id: string, n: number): Conn {
    const to = this.peerSid
    const conn: Conn = new Conn(id, this.stun, {
      sound: stream => this.on.sound?.(stream),
      signal: s => void this.post({ ...s, to, id, ...(s.t === 'offer' ? { n } : {}) } as Wire),
      open: () => this.onDirect(conn),
      closed: () => this.onClosed(conn),
      main: data => { try { this.receive(JSON.parse(data), true) } catch (e) { console.warn('Bad message', e) } },
      fast: data => { try { const m = JSON.parse(data); this.on.app(m.ch, m.d, true) } catch { /* lossy by design */ } },
    })
    this.attempt = conn
    this.refresh()
    return conn
  }

  private onDirect(conn: Conn) {
    if (this.attempt === conn) this.attempt = null
    this.direct = conn
    this.failures = 0
    this.probeBy = 0
    this.path = null
    this.rtt = null
    conn.send(JSON.stringify(this.greeting()))
    if (this.mic) conn.speak(this.mic)
    this.ping()
    void conn.path().then(p => { if (this.direct === conn) { this.path = p; this.refresh() } })
    this.refresh()
    void this.flush()
  }

  private onClosed(conn: Conn) {
    if (this.attempt === conn) {
      this.attempt = null
      this.nextTry = Date.now() + this.time.backoff[Math.min(this.failures++, this.time.backoff.length - 1)]
    } else if (this.direct === conn) {
      this.direct = null
      this.probeBy = 0
      if (!this.stopped) { this.helloSoon(); void this.flush() }
    }
    if (!this.stopped) this.refresh()
  }

  private ping() {
    this.lastPing = Date.now()
    this.direct?.send(JSON.stringify({ t: 'ping', x: Date.now() } satisfies Wire))
  }

  /** Expect an answer soon, or treat the connection as dead. */
  private probe() {
    if (!this.direct || this.probeBy) return
    this.probeBy = Date.now() + this.time.probe
    this.direct.heard = 0
    this.ping()
  }

  private tick() {
    const now = Date.now()
    const slept = now - this.lastTick > this.time.tick * 6
    this.lastTick = now
    if (slept) this.wake(false)
    if (this.day !== dayOf(now)) this.listen()

    if (this.direct) {
      this.peerSeen = this.direct.heard || this.peerSeen
      if (this.probeBy && this.direct.heard) this.probeBy = 0
      if (this.probeBy ? now > this.probeBy : now - this.direct.heard > this.time.silence) this.direct.close()
      else if (now - this.lastPing > this.time.ping) this.ping()
    }
    if (this.attempt && now - this.attempt.born > this.time.attempt) this.attempt.close()
    if (!this.direct) {
      if (now - this.lastHello > this.helloEvery) this.hello()
      this.tryDirect()
    }
    if (this.outAck < this.outSeq && !this.direct && now > this.nextSend) {
      // The peer is here but still lacks something the relays accepted: they may have lost it.
      const repeat = this.gapSince > 0 && now - this.gapSince > this.time.gap && this.route === 'relay'
      if (repeat) this.gapSince = now + this.time.gap * 2
      void this.flush(repeat)
    }
    this.refresh()
  }

  private refresh() {
    const s = this.state
    const key = JSON.stringify(s)
    if (key === this.shown) return
    this.shown = key
    this.on.state(s)
  }
}
