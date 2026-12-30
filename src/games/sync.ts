/**
 * Keeps one small state equal on every phone at the table, over lines that may lose messages or be slow.
 * Always sends the complete state, and repeats it to each player until they report the same digest.
 * `merge` must give the same result whatever the order or number of deliveries.
 */
export interface Rules<T> {
  merge(mine: T, theirs: T): T
  digest(s: T): string
  /** Returns null for anything that is not a valid state. */
  read(raw: unknown): T | null
}
/** Asking to end a match early. `no` is whoever refused, or withdrew the question. */
export interface Vote { g: number; n: number; by: string; yes: string[]; no: string }
/** `closed`: matches up to this number ended early and never come back, whoever still has a copy. */
interface End { closed: number; vote: Vote | null }
type Msg<T> = { h: string; s?: T; e?: End; bye?: 1 }

/** What it takes to end a match early, when everyone playing agrees. */
export interface Ending<T> {
  me: string
  empty: T
  match(s: T): { g: number; players: string[]; over: boolean }
  /** The last match ended early, kept on this phone. */
  load(): unknown
  save(closed: number): void
}

export interface Seats<T> {
  others(): string[]
  send(to: string, m: Msg<T>): void
  /** On relays messages are spaced out, because they limit how often one may post. */
  relayed(to: string): boolean
}

export const SYNC = { repeat: 2500, beat: 4000, beatRelay: 10_000, gather: 500, farewell: 6000 }

interface Other { digest: string; lastSent: number; heard: number; dirty: boolean }

export class Synced<T> {
  private known = new Map<string, Other>()
  private closed = 0
  private closedAt: number | null = null
  vote: Vote | null = null
  constructor(public state: T, private rules: Rules<T>, private seats: Seats<T>, private changed: () => void, private ending?: Ending<T>) {
    const kept = ending?.load()
    if (Number.isSafeInteger(kept)) this.closed = Math.max(0, kept as number)
    this.bury()
  }

  private other(id: string): Other {
    let o = this.known.get(id)
    if (!o) this.known.set(id, (o = { digest: '', lastSent: -1e9, heard: -1e9, dirty: false }))
    return o
  }
  private beat(id: string) { return this.seats.relayed(id) ? SYNC.beatRelay : SYNC.beat }

  present(id: string, now: number) { return now - this.other(id).heard < this.beat(id) * 2.5 }
  /** Everyone else who has the game open. */
  here(now: number) { return this.seats.others().filter(id => this.present(id, now)) }

  set(state: T, now: number) {
    // The match has just ended and this screen is about to close.
    if (this.closing) return
    this.state = state
    this.publish(now)
  }
  private publish(now: number) {
    for (const id of this.seats.others()) {
      const o = this.other(id)
      // Quick taps in a row become one post on relays; tick() sends what is held back.
      o.dirty = true
      if (!this.seats.relayed(id) || now - o.lastSent > SYNC.gather) this.post(id, now, true)
    }
    this.changed()
  }

  receive(from: string, raw: unknown, now: number) {
    const m = raw as Msg<unknown>
    if (!m || typeof m.h !== 'string') return
    const o = this.other(from)
    if (m.bye) { o.heard = -1e9; this.hear(m.e, now); this.changed(); return }
    const back = !this.present(from, now)
    o.heard = now
    o.digest = m.h
    const before = this.digest()
    const theirs = m.s === undefined ? null : this.rules.read(m.s)
    if (theirs) this.state = this.rules.merge(this.state, theirs)
    this.hear(m.e, now)
    const after = this.digest()
    // Someone who has just arrived, or who is behind, gets the full state. A plain update gets a receipt.
    // An older version never learns about endings. Answering it at once, every time, would never stop; tick() repeats instead.
    const deaf = !m.e && !back && !!this.end().e
    if (after !== m.h) { if ((theirs || m.e || back) && !deaf) this.post(from, now, true) }
    else if (theirs || m.e || back) this.post(from, now, false)
    if (after !== before || back) this.changed()
  }

  tick(now: number) {
    // Whoever had not answered may have left.
    if (this.agreed(now)) this.close(now)
    const digest = this.digest()
    for (const id of this.seats.others()) {
      const o = this.other(id), quiet = now - o.lastSent, here = this.present(id, now)
      // Someone who does not have the game open only gets an occasional sign of life, which invites them.
      if (here && (o.dirty ? quiet > SYNC.gather : o.digest !== digest && quiet > SYNC.repeat)) this.post(id, now, true)
      else if (quiet > this.beat(id)) this.post(id, now, false)
    }
  }

  leave() {
    const v = this.pending(), me = this.ending?.me
    if (v && v.by === me) this.vote = { ...v, no: me }
    for (const id of this.seats.others()) this.seats.send(id, { h: '', bye: 1, ...this.end() })
  }

  // ── Ending a match early ─────────────────────────────────
  get closing() { return this.closedAt !== null }
  /** The highest match number seen, so the next one is always higher. */
  get last() { return Math.max(this.closed, this.ending?.match(this.state).g ?? 0) }
  /** The question everyone is answering now. */
  pending(): Vote | null {
    const m = this.ending?.match(this.state), v = this.vote
    return m && v && !v.no && m.g > 0 && v.g === m.g && !m.over ? v : null
  }
  /** Those still here who have not agreed yet. */
  missing(now: number): string[] {
    const v = this.pending()
    return v ? this.ending!.match(this.state).players.filter(p => !v.yes.includes(p) && (p === this.ending!.me || this.present(p, now))) : []
  }
  canAsk(now: number) {
    const m = this.ending?.match(this.state)
    return !!m && !this.closing && m.g > 0 && !m.over && !this.pending() && m.players.includes(this.ending!.me) && m.players.some(p => p !== this.ending!.me && this.present(p, now))
  }
  /** Asks to end the match, or agrees if someone else already did. */
  agree(now: number) {
    const e = this.ending, v = this.pending()
    if (!e || (!v && !this.canAsk(now))) return
    const g = e.match(this.state).g
    this.vote = v ? { ...v, yes: [...new Set([...v.yes, e.me])].sort() } : { g, n: this.vote?.g === g ? this.vote.n + 1 : 1, by: e.me, yes: [e.me], no: '' }
    if (this.agreed(now)) this.close(now); else this.publish(now)
  }
  refuse(now: number) {
    const v = this.pending()
    if (v) { this.vote = { ...v, no: this.ending!.me }; this.publish(now) }
  }
  /** After ending: true once the others know, or have left, or it has taken too long. */
  settled(now: number) {
    if (this.closedAt === null) return false
    const digest = this.digest()
    return now - this.closedAt > SYNC.farewell || this.here(now).every(id => this.other(id).digest === digest)
  }

  /** Only a phone whose own player agreed decides, and never on one person's word. */
  private agreed(now: number) {
    const v = this.pending(), m = this.ending?.match(this.state)
    return !!v && v.yes.includes(this.ending!.me) && v.yes.filter(p => m!.players.includes(p)).length > 1 && !this.missing(now).length
  }
  private close(now: number) {
    this.closed = this.ending!.match(this.state).g
    this.closedAt = now
    this.bury()
    this.ending!.save(this.closed)
    this.publish(now)
  }
  /** Drops a match that has already been ended. */
  private bury() {
    const e = this.ending, g = e?.match(this.state).g ?? 0
    if (e && g > 0 && g <= this.closed) { this.state = e.empty; this.vote = null }
  }
  private hear(raw: unknown, now: number) {
    const e = raw as End | undefined, w = e?.vote, asked = this.pending()
    if (!this.ending) return
    if (Number.isSafeInteger(e?.closed) && e!.closed > this.closed) {
      this.closed = e!.closed
      this.ending.save(this.closed)
    }
    this.bury()
    // Only a match we were asked about closes the screen; news about an old one does not.
    if (asked && asked.g <= this.closed && !this.ending.match(this.state).g) this.closedAt ??= now
    if (w && w.g === this.ending.match(this.state).g && w.g > 0 && Number.isSafeInteger(w.n) && typeof w.by === 'string' && typeof w.no === 'string' && Array.isArray(w.yes) && w.yes.length <= 6 && w.yes.every(p => typeof p === 'string')) {
      const v = this.vote?.g === w.g ? this.vote : null
      // Two people asking at once is one question, and both have agreed.
      this.vote = !v || w.n > v.n ? { g: w.g, n: w.n, by: w.by, yes: w.yes, no: w.no }
        : w.n < v.n ? v : { ...v, by: v.by < w.by ? v.by : w.by, yes: [...new Set([...v.yes, ...w.yes])].sort(), no: v.no > w.no ? v.no : w.no }
    }
    if (this.agreed(now)) this.close(now)
  }
  /** Nothing at all unless a match was ended or someone asked, so older versions understand the rest. */
  private end(): { e?: End } {
    const g = this.ending?.match(this.state).g ?? 0, vote = g > 0 && this.vote?.g === g ? this.vote : null, closed = g > this.closed ? 0 : this.closed
    return vote || closed ? { e: { closed, vote } } : {}
  }
  private digest() {
    const { e } = this.end(), v = e?.vote
    return this.rules.digest(this.state) + (e ? '|' + JSON.stringify([e.closed, v && [v.n, v.by, v.yes, v.no]]) : '')
  }

  private post(to: string, now: number, full: boolean) {
    const o = this.other(to), h = this.digest()
    o.lastSent = now
    if (full) o.dirty = false
    this.seats.send(to, full ? { h, s: this.state, ...this.end() } : { h })
  }
}

/** Game numbers only grow, and two people starting at the same moment get different ones. */
export const nextGame = (last: number) => Math.max(last + 1, Date.now() * 1000 + Math.floor(Math.random() * 1000))
export const readPlayers = (raw: unknown, seats: number): string[] | null =>
  // Games saved before groups existed had two seats and no names.
  raw === undefined && seats === 2 ? ['0', '1']
    : Array.isArray(raw) && raw.length === seats && seats <= 6 && new Set(raw).size === seats && raw.every(p => typeof p === 'string' && p.length <= 64) ? raw : null
