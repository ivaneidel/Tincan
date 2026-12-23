import type { Role } from '../net/crypto'

/** Court units. Role 0 defends the bottom edge (y = H), role 1 the top one; the view turns it around. */
export const W = 100, H = 150, PADDLE = 24, RADIUS = 2, WIN = 7
const EDGE = 8
const SERVE_SPEED = 85, MAX_SPEED = 210, SPEED_UP = 1.06
const SERVE_WAIT = 1300
const GONE = 700
const WINDOW = 5000

export const planeOf = (r: Role) => (r === 0 ? H - EDGE - RADIUS : EDGE + RADIUS)

/** The whole game: a straight flight that began at time `t` on role 0's clock, and the score. */
export interface Flight {
  n: number
  over: boolean
  x: number; y: number; vx: number; vy: number
  t: number
  score: [number, number]
}

/** Sent about 60 times a second. Complete each time, so losing one costs a frame and nothing else. */
export interface Packet {
  id: string
  s: number
  /** Sender's clock, and an echo of the last clock value it got plus how long it held it. */
  t: number
  e: [t: number, held: number] | null
  /** Sender's paddle, and the receiver's own paddle as the sender last saw it. */
  p: number
  r: number
  f: Flight | null
  /** Number of the finished game the sender wants to replay. */
  again: number
}

export interface Stats { rtt: number | null; jitter: number; loss: number }

/** Position along one axis with walls at lo and hi. */
function bounce(from: number, distance: number, lo: number, hi: number) {
  const span = hi - lo
  const u = (((from - lo + distance) % (2 * span)) + 2 * span) % (2 * span)
  return lo + (u > span ? 2 * span - u : u)
}

/** Only the player the ball is flying towards may decide what happens next. That rules out disagreements. */
export const ownerOf = (f: Flight): Role => (f.over ? 0 : f.vy > 0 ? 0 : 1)
const arrival = (f: Flight) => f.t + ((planeOf(ownerOf(f)) - f.y) / f.vy) * 1000

export function ballAt(f: Flight, time: number) {
  // Past the paddle line nothing is known until its owner says so: wait there.
  const dt = Math.max(0, Math.min(time, arrival(f)) - f.t) / 1000
  return { x: bounce(f.x, f.vx * dt, RADIUS, W - RADIUS), y: f.y + f.vy * dt }
}

const finite = (...v: unknown[]) => v.every(x => typeof x === 'number' && Number.isFinite(x))
function readFlight(f: any): Flight | null {
  if (!f || !Number.isSafeInteger(f.n) || !finite(f.x, f.y, f.vx, f.vy, f.t, f.score?.[0], f.score?.[1]) || Math.abs(f.vy) < 1) return null
  return { n: f.n, over: !!f.over, x: f.x, y: f.y, vx: f.vx, vy: f.vy, t: f.t, score: [f.score[0], f.score[1]] }
}

export class PongCore {
  paddle = W / 2
  peerPaddle = W / 2
  /** My paddle as it looks after a trip to the other phone and back. */
  echo = W / 2
  flight: Flight | null = null
  history: { at: number; rtt: number }[] = []

  private seq = 0
  private peerId = ''
  private peerSeq = 0
  private arrivals: { at: number; s: number }[] = []
  private last: { t: number; at: number } | null = null
  private offsets: { at: number; rtt: number; offset: number }[] = []
  private offset: number | null = null
  private wanted = -1

  constructor(readonly role: Role, private id: string, private random: () => number = Math.random) {}

  present(now: number) { return !!this.last && now - this.last.at < GONE }
  ready(now: number) { return this.present(now) && this.offset !== null }
  /** Role 0's clock, as best this phone can tell. */
  shared(now: number) { return now + (this.role === 0 ? 0 : this.offset ?? 0) }

  packet(now: number): Packet {
    return { id: this.id, s: ++this.seq, t: now, e: this.last && [this.last.t, now - this.last.at], p: this.paddle, r: this.peerPaddle, f: this.flight, again: this.wanted }
  }

  receive(raw: unknown, now: number) {
    const p = raw as Packet
    if (!p || typeof p.id !== 'string' || !finite(p.s, p.t, p.p, p.r)) return
    const interrupted = !!this.last && now - this.last.at >= GONE
    if (p.id !== this.peerId) {
      this.peerId = p.id; this.peerSeq = 0; this.arrivals = []; this.offsets = []; this.offset = null
    }
    this.arrivals.push({ at: now, s: p.s })
    while (this.arrivals[0].at < now - WINDOW) this.arrivals.shift()
    if (p.s > this.peerSeq) {
      this.peerSeq = p.s
      this.last = { t: p.t, at: now }
      this.peerPaddle = clampPaddle(p.p)
      this.echo = clampPaddle(p.r)
    }
    if (p.e && finite(p.e[0], p.e[1])) this.measure(now - p.e[0] - p.e[1], p.t, now)

    const f = readFlight(p.f)
    if (f && (!this.flight || f.n > this.flight.n)) this.flight = f
    else if (interrupted) this.resume(now)

    if (this.role !== 0 || this.offset === null) return
    if (!this.flight && !f) this.serve(now, [0, 0], this.random() < 0.5 ? 0 : 1)
    else if (this.flight?.over && p.again === this.flight.n) this.rematch(now)
  }

  private measure(rtt: number, theirs: number, now: number) {
    if (rtt < 0 || rtt > 10_000) return
    this.history.push({ at: now, rtt })
    while (this.history[0].at < now - WINDOW) this.history.shift()
    // The quickest recent trip had the least queueing, so its midpoint is the best clock comparison.
    this.offsets.push({ at: now, rtt, offset: theirs + rtt / 2 - now })
    while (this.offsets[0].at < now - 2000) this.offsets.shift()
    const best = this.offsets.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset
    this.offset = this.offset === null || Math.abs(best - this.offset) > 50 ? best : this.offset + (best - this.offset) * 0.05
  }

  stats(now: number): Stats {
    const h = this.history.filter(x => x.at > now - WINDOW)
    if (!h.length) return { rtt: null, jitter: 0, loss: 0 }
    const recent = h.slice(-15).map(x => x.rtt).sort((a, b) => a - b)
    let jitter = 0
    for (let i = 1; i < h.length; i++) jitter += Math.abs(h[i].rtt - h[i - 1].rtt)
    let lo = Infinity, hi = 0
    for (const a of this.arrivals) { lo = Math.min(lo, a.s); hi = Math.max(hi, a.s) }
    const expected = hi - lo + 1
    return { rtt: recent[recent.length >> 1], jitter: h.length > 1 ? jitter / (h.length - 1) : 0, loss: expected > 0 ? Math.max(0, 1 - this.arrivals.length / expected) : 0 }
  }

  /** Decides the outcome when the ball reaches this player's paddle. */
  step(now: number): 'hit' | 'miss' | null {
    const f = this.flight
    if (!f || f.over || ownerOf(f) !== this.role || !this.ready(now)) return null
    const due = arrival(f), late = this.shared(now) - due
    if (late < 0) return null
    // This phone was asleep or frozen. Losing a point for that would be unfair, so play it again.
    if (late > 250) { this.resume(now); return null }
    const at = ballAt(f, due)
    const off = (at.x - this.paddle) / (PADDLE / 2 + RADIUS)
    if (Math.abs(off) <= 1) {
      const speed = Math.min(MAX_SPEED, Math.hypot(f.vx, f.vy) * SPEED_UP), angle = off * 0.95
      this.flight = { ...f, n: f.n + 1, x: at.x, y: at.y, vx: speed * Math.sin(angle), vy: speed * Math.cos(angle) * (this.role === 0 ? -1 : 1), t: due }
      return 'hit'
    }
    const score: [number, number] = [...f.score]
    const winner: Role = this.role === 0 ? 1 : 0
    score[winner]++
    if (score[winner] >= WIN) this.flight = { ...f, n: f.n + 1, over: true, score }
    else this.serve(now, score, winner)
    return 'miss'
  }

  private serve(now: number, score: [number, number], to: Role) {
    const angle = (this.random() - 0.5) * 1.1
    this.flight = {
      n: (this.flight?.n ?? 0) + 1, over: false, x: W / 2, y: H / 2, score, t: this.shared(now) + SERVE_WAIT,
      vx: SERVE_SPEED * Math.sin(angle), vy: SERVE_SPEED * Math.cos(angle) * (to === 0 ? 1 : -1),
    }
  }

  private resume(now: number) {
    if (this.flight && !this.flight.over && ownerOf(this.flight) === this.role && this.offset !== null) this.serve(now, this.flight.score, this.role)
  }

  get wantsAgain() { return !!this.flight?.over && this.wanted === this.flight.n }
  again(now: number) {
    if (!this.flight?.over) return
    this.wanted = this.flight.n
    if (this.role === 0 && this.ready(now)) this.rematch(now)
  }
  private rematch(now: number) { this.serve(now, [0, 0], this.random() < 0.5 ? 0 : 1) }
}

export const clampPaddle = (x: number) => Math.max(PADDLE / 2, Math.min(W - PADDLE / 2, x))
