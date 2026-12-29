/**
 * A drawing is one list of numbers that only grows, so sending it means sending what comes after
 * a given place. PEN is followed by a style and then x, y pairs in 0..1000. Undo is one more entry.
 */
export const SIDE = 1000, PEN = -1, UNDO = -2, CLEAR = -3
/** Numbers per message, and per drawing. */
export const CHUNK = 1500, MOST = 40_000

export interface Stroke { style: number; xy: number[] }
/** null stands for a cleared sheet, so clearing can be undone too. */
export type Item = Stroke | null

/** Reads a log piece by piece; a piece may end anywhere. */
export class Reader {
  items: Item[] = []
  at = 0
  /** Changes whenever something already drawn went away. */
  redone = 0
  private open: Stroke | null = null
  private style = false
  read(log: number[], to = log.length) {
    for (; this.at < Math.min(to, log.length); this.at++) {
      const v = log[this.at]
      if (v === PEN) { this.style = true; this.open = null }
      else if (v === UNDO) { this.items.pop(); this.open = null; this.redone++ }
      else if (v === CLEAR) { this.items.push(null); this.open = null; this.redone++ }
      else if (this.style) { this.style = false; this.open = { style: v, xy: [] }; this.items.push(this.open) }
      else this.open?.xy.push(v)
    }
  }
}

export type InkMsg = { p: 'ink'; key: string; at: number; d: number[]; left: number }
interface Lines { relayed(id: string): boolean; send(to: string, m: Omit<InkMsg, 'p' | 'key' | 'left'>): boolean }

/** The drawing phone: sends each viewer what they lack. Relays ban chatter, so there it goes in large, slow pieces. */
export class InkOut {
  private to = new Map<string, { sent: number; last: number }>()
  constructor(private lines: Lines) {}
  flush(log: number[], viewers: string[], now: number) {
    const slow = viewers.filter(this.lines.relayed).length
    for (const id of viewers) {
      let v = this.to.get(id)
      if (!v) this.to.set(id, (v = { sent: 0, last: -1e9 }))
      const relayed = this.lines.relayed(id), every = relayed ? Math.max(2000, slow * 1000) : 80, beat = relayed ? Math.max(8000, slow * 2000) : 2000
      const quiet = now - v.last
      // An empty piece still tells where the drawing is, so a lost one gets noticed.
      if (quiet < (log.length > v.sent ? every : beat)) continue
      const d = log.slice(v.sent, v.sent + CHUNK)
      v.last = now
      if (this.lines.send(id, { at: v.sent, d })) v.sent += d.length
    }
  }
  /** They say they only have this much. */
  rewind(id: string, have: number) { this.to.set(id, { sent: Math.max(0, have), last: -1e9 }) }
}

/** A watching phone. */
export class InkIn {
  log: number[] = []
  private gap = false
  private asked = -1e9
  private heard: number
  constructor(readonly key: string, now: number) { this.heard = now }
  receive(at: number, d: unknown, now: number) {
    if (!Number.isSafeInteger(at) || at < 0 || !Array.isArray(d) || d.length > CHUNK || !d.every(v => Number.isInteger(v) && v >= CLEAR && v <= SIDE)) return
    this.heard = now
    this.gap = at > this.log.length
    if (!this.gap && this.log.length < MOST + CHUNK) this.log.push(...d.slice(this.log.length - at))
  }
  /** True when it is time to tell the other phone how much arrived. */
  ask(now: number, relayed: boolean) {
    const wait = this.gap ? 0 : this.log.length ? (relayed ? 20_000 : 5000) : relayed ? 5000 : 1500
    if (now - this.heard < wait || now - this.asked < (relayed ? 5000 : 1000)) return false
    this.asked = now
    return true
  }
}
