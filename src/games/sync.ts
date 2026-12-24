/**
 * Keeps one small state equal on both phones over a line that may lose messages or be slow.
 * Always sends the complete state, and repeats it until the other side reports the same digest.
 * `merge` must give the same result whatever the order or number of deliveries.
 */
export interface Rules<T> {
  merge(mine: T, theirs: T): T
  digest(s: T): string
  /** Returns null for anything that is not a valid state. */
  read(raw: unknown): T | null
}
type Msg<T> = { h: string; s?: T; bye?: 1 }

export const SYNC = { repeat: 2500, beat: 4000, beatRelay: 10_000, gather: 500 }

export class Synced<T> {
  private theirs = ''
  private lastSent = -1e9
  private dirty = false
  private heard = -1e9
  constructor(
    public state: T,
    private rules: Rules<T>,
    private send: (m: Msg<T>) => void,
    private changed: () => void,
    /** On relays messages are spaced out, because they limit how often one may post. */
    private relayed: () => boolean = () => false,
  ) {}

  present(now: number) { return now - this.heard < (this.relayed() ? SYNC.beatRelay : SYNC.beat) * 2.5 }
  get agreed() { return this.theirs === this.rules.digest(this.state) }

  set(state: T, now: number) {
    this.state = state
    // Quick taps in a row become one post on relays; tick() sends what is held back.
    this.dirty = true
    if (!this.relayed() || now - this.lastSent > SYNC.gather) this.post(now, true)
    this.changed()
  }

  receive(raw: unknown, now: number) {
    const m = raw as Msg<unknown>
    if (!m || typeof m.h !== 'string') return
    if (m.bye) { this.heard = -1e9; this.changed(); return }
    const back = !this.present(now)
    this.heard = now
    this.theirs = m.h
    const before = this.rules.digest(this.state)
    const theirs = m.s === undefined ? null : this.rules.read(m.s)
    if (theirs) this.state = this.rules.merge(this.state, theirs)
    const after = this.rules.digest(this.state)
    // Someone who has just arrived, or who is behind, gets the full state. A plain update gets a receipt.
    if (after !== m.h) { if (theirs || back) this.post(now, true) }
    else if (theirs || back) this.post(now, false)
    if (after !== before || back) this.changed()
  }

  tick(now: number) {
    const quiet = now - this.lastSent
    if (this.dirty ? quiet > SYNC.gather : !this.agreed && quiet > SYNC.repeat) this.post(now, true)
    else if (quiet > (this.relayed() ? SYNC.beatRelay : SYNC.beat)) this.post(now, false)
  }

  leave() { this.send({ h: '', bye: 1 }) }

  private post(now: number, full: boolean) {
    this.lastSent = now
    if (full) this.dirty = false
    const h = this.rules.digest(this.state)
    this.send(full ? { h, s: this.state } : { h })
  }
}
