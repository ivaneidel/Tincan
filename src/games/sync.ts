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
type Msg<T> = { h: string; s?: T; bye?: 1 }

export interface Seats<T> {
  others(): string[]
  send(to: string, m: Msg<T>): void
  /** On relays messages are spaced out, because they limit how often one may post. */
  relayed(to: string): boolean
}

export const SYNC = { repeat: 2500, beat: 4000, beatRelay: 10_000, gather: 500 }

interface Other { digest: string; lastSent: number; heard: number; dirty: boolean }

export class Synced<T> {
  private known = new Map<string, Other>()
  constructor(public state: T, private rules: Rules<T>, private seats: Seats<T>, private changed: () => void) {}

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
    this.state = state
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
    if (m.bye) { o.heard = -1e9; this.changed(); return }
    const back = !this.present(from, now)
    o.heard = now
    o.digest = m.h
    const before = this.rules.digest(this.state)
    const theirs = m.s === undefined ? null : this.rules.read(m.s)
    if (theirs) this.state = this.rules.merge(this.state, theirs)
    const after = this.rules.digest(this.state)
    // Someone who has just arrived, or who is behind, gets the full state. A plain update gets a receipt.
    if (after !== m.h) { if (theirs || back) this.post(from, now, true) }
    else if (theirs || back) this.post(from, now, false)
    if (after !== before || back) this.changed()
  }

  tick(now: number) {
    const digest = this.rules.digest(this.state)
    for (const id of this.seats.others()) {
      const o = this.other(id), quiet = now - o.lastSent, here = this.present(id, now)
      // Someone who does not have the game open only gets an occasional sign of life, which invites them.
      if (here && (o.dirty ? quiet > SYNC.gather : o.digest !== digest && quiet > SYNC.repeat)) this.post(id, now, true)
      else if (quiet > this.beat(id)) this.post(id, now, false)
    }
  }

  leave() { for (const id of this.seats.others()) this.seats.send(id, { h: '', bye: 1 }) }

  private post(to: string, now: number, full: boolean) {
    const o = this.other(to), h = this.rules.digest(this.state)
    o.lastSent = now
    if (full) o.dirty = false
    this.seats.send(to, full ? { h, s: this.state } : { h })
  }
}

/** Game numbers only grow, and two people starting at the same moment get different ones. */
export const nextGame = (last: number) => Math.max(last + 1, Date.now() * 1000 + Math.floor(Math.random() * 1000))
export const readPlayers = (raw: unknown, seats: number): string[] | null =>
  // Games saved before groups existed had two seats and no names.
  raw === undefined && seats === 2 ? ['0', '1']
    : Array.isArray(raw) && raw.length === seats && seats <= 6 && new Set(raw).size === seats && raw.every(p => typeof p === 'string' && p.length <= 64) ? raw : null
