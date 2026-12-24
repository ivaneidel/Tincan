import { readPlayers, type Rules } from './sync'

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
  players: string[]
  /** One column of times per seat. Each phone only ever adds to its own, so there is nothing to argue about. */
  log: number[][]
  /** Rounds closed without waiting any longer for people who left. */
  done: number
}
export const noShapes: Shapes = { g: 0, players: [], log: [], done: 0 }
export const newShapes = (g: number, players: string[]): Shapes => ({ g, players, log: players.map(() => []), done: 0 })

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

export const settled = (s: Shapes, round: number) => round < s.done || s.log.every(l => l.length > round)

/** Winner of a round: a seat, 'tie', or null while a time is still missing. */
export function winnerOf(s: Shapes, round: number): number | 'tie' | null {
  if (!settled(s, round)) return null
  const times = s.log.map(l => l[round] ?? BEATEN).map(v => (v === BEATEN ? Infinity : v)), best = Math.min(...times)
  return best === Infinity || times.filter(v => v === best).length > 1 ? 'tie' : times.indexOf(best)
}
export function scoreOf(s: Shapes): number[] {
  const score = s.log.map(() => 0)
  for (let i = 0; i < Math.max(0, ...s.log.map(l => l.length)); i++) { const w = winnerOf(s, i); if (typeof w === 'number') score[w]++ }
  return score
}
export const shapesOver = (s: Shapes) => Math.max(0, ...scoreOf(s)) >= WIN

export const shapesRules: Rules<Shapes> = {
  merge: (a, b) => (b.g !== a.g ? (b.g > a.g ? b : a) : { ...a, done: Math.max(a.done, b.done), log: a.log.map((l, i) => ((b.log[i]?.length ?? 0) > l.length ? b.log[i] : l)) }),
  digest: s => `${s.g}.${s.log.map(l => l.length).join('-')}.${s.done}`,
  read(raw) {
    const s = raw as Shapes
    if (s?.g === 0) return noShapes
    const players = readPlayers(s?.players, s?.log?.length ?? 0), done = s?.done ?? 0
    const fine = s && players && players.length > 1 && Number.isSafeInteger(s.g) && s.g > 0 && Number.isSafeInteger(done) && done >= 0 && done < 500
      && s.log.every(l => Array.isArray(l) && l.length < 500 && l.every(v => v === BEATEN || (Number.isFinite(v) && v >= 0)))
    return fine ? { g: s.g, players: players!, log: s.log, done } : null
  },
}

export type Phase = 'waiting' | 'result' | 'ready' | 'live' | 'over' | 'watching'

/** One player's side: when to show a board, and how long they took. */
export class ShapesPlayer {
  phase: Phase = 'waiting'
  penalty = 0
  private since = 0
  private shownAt = 0
  private round = -1
  private game = -1
  constructor(readonly id: string) {}

  /** Returns a new state when something was decided by the clock or by someone's absence. */
  step(s: Shapes, here: (id: string) => boolean, now: number): Shapes | null {
    const me = s.players.indexOf(this.id)
    if (s.g !== this.game) { this.game = s.g; this.round = -1; this.phase = 'waiting' }
    if (s.g === 0) return null
    if (shapesOver(s)) { this.phase = 'over'; return null }
    if (me < 0) { this.phase = 'watching'; return null }
    if (this.phase === 'over') this.phase = 'waiting'
    const round = s.log[me].length, company = s.players.some((p, i) => i !== me && here(p))
    // The others went on without us; those rounds are lost.
    if (s.done > round) { this.phase = 'waiting'; return this.write(s, me, Array(s.done - round).fill(BEATEN)) }
    if (this.phase === 'live') {
      const best = Math.min(...s.log.map(l => l[round] ?? BEATEN).filter(v => v !== BEATEN))
      return this.elapsed(now) > best ? this.finish(s, me, BEATEN, now) : null
    }
    if (this.phase === 'ready' || (this.phase === 'result' && now - this.since < 1900)) return null
    if (round > 0 && !settled(s, round - 1)) {
      const missing = s.players.filter((_, i) => s.log[i].length < round)
      return company && !missing.some(here) ? { ...s, done: round } : null
    }
    // Everyone has finished the previous round; from here each phone runs its own clock.
    if (!company) { this.phase = 'waiting'; return null }
    this.phase = 'ready'; this.since = now; this.round = round; this.penalty = 0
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
    return this.finish(s, s.players.indexOf(this.id), Math.max(0, Math.round(this.elapsed(at) * 10) / 10), at)
  }
  private finish(s: Shapes, me: number, time: number, now: number): Shapes {
    this.phase = 'result'; this.since = now
    return this.write(s, me, [time])
  }
  private write(s: Shapes, me: number, times: number[]): Shapes {
    return { ...s, log: s.log.map((l, i) => (i === me ? [...l, ...times] : l)) }
  }
}
