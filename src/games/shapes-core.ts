import type { Role } from '../net/crypto'
import type { Rules } from './sync'

/** 100 x 100 drawings that stay distinct when tilted. */
export const SHAPES: string[] = [
  'M50 8a42 42 0 1 0 .1 0z',
  'M14 14H86V86H14z',
  'M50 10L92 84H8z',
  'M50 6L61 37 94 38 68 58 77 90 50 71 23 90 32 58 6 38 39 37z',
  'M36 8H64V36H92V64H64V92H36V64H8V36H36z',
  'M50 88C-8 48 14 10 38 14 46 16 50 24 50 28 50 24 54 16 62 14 86 10 108 48 50 88z',
  'M50 8L88 29V71L50 92 12 71V29z',
  'M66 10A42 42 0 1 0 90 66 34 34 0 1 1 66 10z',
  'M50 6C62 30 80 44 80 64A30 30 0 0 1 20 64C20 44 38 30 50 6z',
  'M8 32A42 42 0 0 0 92 32z',
  'M56 6L18 56H46L40 94 82 40H54z',
  'M20 10H48V62H84V90H20z',
  'M50 6L92 48H66V92H34V48H8z',
  'M8 34H92V66H8z',
  'M50 4L62 38 96 50 62 62 50 96 38 62 4 50 38 38z',
  'M30 14H70L92 86H8z',
]
export const CELLS = 12, WIN = 5, PENALTY = 1000, COLORS = 4
/** Written when the other player's time is already better than anything still possible. */
const BEATEN = -1

export interface Shapes {
  g: number
  /** One column of times per player. Each phone only ever adds to its own, so there is nothing to argue about. */
  log: [number[], number[]]
}
export const noShapes: Shapes = { g: 0, log: [[], []] }

export interface Board { cells: { shape: number; tilt: number; color: number }[]; target: number; delay: number }
/** Both phones build the same board from the game and round numbers. */
export function board(g: number, round: number): Board {
  let a = (g % 2 ** 32 ^ Math.imul(round + 1, 0x9e3779b1)) >>> 0
  const random = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  const deck = SHAPES.map((_, i) => i)
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
  return {
    cells: deck.slice(0, CELLS).map(shape => ({ shape, tilt: Math.round((random() - 0.5) * 44), color: Math.floor(random() * COLORS) })),
    target: Math.floor(random() * CELLS),
    delay: 900 + random() * 1600,
  }
}

/** Winner of a round: a player, 'tie', or null while someone's time is missing. */
export function winnerOf(s: Shapes, round: number): Role | 'tie' | null {
  const [a, b] = [s.log[0][round], s.log[1][round]]
  if (a === undefined || b === undefined) return null
  if (a === b) return 'tie'
  return a === BEATEN ? 1 : b === BEATEN ? 0 : a < b ? 0 : 1
}
export function scoreOf(s: Shapes): [number, number] {
  const score: [number, number] = [0, 0]
  for (let i = 0; i < Math.min(s.log[0].length, s.log[1].length); i++) { const w = winnerOf(s, i); if (w !== null && w !== 'tie') score[w]++ }
  return score
}
export const shapesOver = (s: Shapes) => Math.max(...scoreOf(s)) >= WIN

export const shapesRules: Rules<Shapes> = {
  merge: (a, b) => (b.g !== a.g ? (b.g > a.g ? b : a) : { g: a.g, log: [0, 1].map(i => (b.log[i].length > a.log[i].length ? b.log[i] : a.log[i])) as Shapes['log'] }),
  digest: s => `${s.g}.${s.log[0].length}.${s.log[1].length}`,
  read(raw) {
    const s = raw as Shapes
    const fine = s && Number.isSafeInteger(s.g) && s.g >= 0 && s.log?.length === 2 && s.log.every(l => Array.isArray(l) && l.length < 500 && l.every(v => v === BEATEN || (Number.isFinite(v) && v >= 0)))
    return fine ? { g: s.g, log: s.log } : null
  },
}

export type Phase = 'waiting' | 'result' | 'ready' | 'live' | 'over'

/** One player's side: when to show a board, and how long they took. */
export class ShapesPlayer {
  phase: Phase = 'waiting'
  penalty = 0
  private since = 0
  private shownAt = 0
  private round = -1
  private game = -1
  constructor(readonly me: Role) {}

  /** Returns a new state when this player's round was decided by the clock. */
  step(s: Shapes, here: boolean, now: number): Shapes | null {
    const mine = s.log[this.me], theirs = s.log[this.me === 0 ? 1 : 0], round = mine.length
    if (s.g !== this.game) { this.game = s.g; this.round = -1; this.phase = 'waiting' }
    if (s.g === 0) return null
    if (shapesOver(s)) { this.phase = 'over'; return null }
    if (this.phase === 'over') this.phase = 'waiting'
    if (this.phase === 'live') {
      const best = theirs[round]
      if (best !== undefined && best !== BEATEN && this.elapsed(now) > best) return this.finish(s, BEATEN, now)
      return null
    }
    if (this.phase === 'result' && now - this.since < 1900) return null
    // Start only once the other has finished the previous round; from there each phone runs its own clock.
    if (this.phase !== 'ready') {
      if (!here || theirs.length < round) { this.phase = theirs.length < round && this.phase === 'result' ? 'result' : 'waiting'; return null }
      this.phase = 'ready'; this.since = now; this.round = round; this.penalty = 0
    }
    return null
  }
  get current() { return this.round }
  /** True when the wait is over and the board should be drawn on this frame. */
  due(s: Shapes, now: number) { return this.phase === 'ready' && now - this.since >= board(s.g, this.round).delay }
  shown(at: number) { this.phase = 'live'; this.shownAt = at }
  elapsed(now: number) { return now - this.shownAt + this.penalty }

  tap(s: Shapes, cell: number, at: number): Shapes | 'wrong' | null {
    if (this.phase !== 'live') return null
    if (cell !== board(s.g, this.round).target) { this.penalty += PENALTY; return 'wrong' }
    return this.finish(s, Math.max(0, Math.round(this.elapsed(at) * 10) / 10), at)
  }
  private finish(s: Shapes, time: number, now: number): Shapes {
    this.phase = 'result'; this.since = now
    const log = [...s.log] as Shapes['log']
    log[this.me] = [...log[this.me], time]
    return { g: s.g, log }
  }
}
