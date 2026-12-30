import { readPlayers, type Rules } from './sync'
import { KINDS, type Kind, type Word } from './words'

/** One draws, the others guess. Nothing here ever holds the word before the turn is over. */
export const SECS = [60, 90, 120], TURNS = [1, 2, 3, 4, 5], LEVELS = [0, 1, 2], MEDIUM = 1
export interface Setup { turns: number; secs: number; /** Easy, medium or hard. Missing if it came through a phone with the first version. */ level?: number }
/** With two there are fewer turns to wait for, so each one draws more. */
export const defaults = (players: number): Setup => ({ turns: players > 2 ? 2 : 4, secs: 90, level: MEDIUM })
const KEPT = 40, LONGEST = 40

export interface Said { seat: number; id: number; text: string; near: boolean }
export interface Doodle extends Setup {
  g: number
  /** Grows with every change. */
  n: number
  players: string[]
  first: number
  turn: number
  phase: 'pick' | 'draw' | 'over'
  kind: Kind | ''
  /** Wrong guesses of this turn. */
  said: Said[]
  score: number[]
  /** How the previous turn ended. No word: whoever drew left. */
  last: { seat: number; by: number; word: Pick<Word, 'en' | 'es'> | null } | null
}
export const noDoodle: Doodle = { g: 0, n: 0, players: [], turns: 2, secs: 90, first: 0, turn: 0, phase: 'pick', kind: '', said: [], score: [], last: null }
export const newDoodle = (g: number, players: string[], first: number, { turns, secs, level = MEDIUM }: Setup): Doodle => ({ ...noDoodle, g, n: 1, players, first, turns, secs, level, score: players.map(() => 0) })

export const total = (s: Doodle) => s.turns * s.players.length
export const drawer = (s: Doodle) => (s.first + s.turn) % Math.max(1, s.players.length)
export const turnKey = (s: Doodle) => `${s.g}.${s.turn}`
/** Two people cannot compete at this: every hit is good for both. */
export const together = (s: Doodle) => s.players.length === 2

export const pick = (s: Doodle, kind: Kind): Doodle => (s.phase === 'pick' ? { ...s, n: s.n + 1, phase: 'draw', kind, said: [] } : s)
/** Ends the turn. `by`: the seat that got it, or -1. */
export function finish(s: Doodle, by: number, word: Word | null): Doodle {
  if (s.phase === 'over' || !s.g) return s
  const seat = drawer(s), turn = s.turn + 1
  return {
    ...s, n: s.n + 1, turn, phase: turn >= total(s) ? 'over' : 'pick', kind: '', said: [],
    score: s.score.map((v, i) => v + (by >= 0 && (i === by || i === seat) ? 1 : 0)),
    last: { seat, by, word: word && { en: word.en, es: word.es } },
  }
}
/** Only the phone of whoever draws calls this: it is the only one that knows the word. */
export function guess(s: Doodle, seat: number, id: number, text: string, word: Word): Doodle {
  if (s.phase !== 'draw' || seat < 0 || seat === drawer(s) || s.said.some(x => x.seat === seat && x.id >= id)) return s
  const how = judge(text, word)
  if (how === 'right') return finish(s, seat, word)
  return { ...s, n: s.n + 1, said: [...s.said, { seat, id, text: text.slice(0, LONGEST), near: how === 'near' }].slice(-KEPT) }
}

// ── Judging a guess ────────────────────────────────────────
const ARTICLES = /^(a|an|the|to|el|la|los|las|un|una|unos|unas) (?=.)/
const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(ARTICLES, '').replace(/ /g, '')
const forms = (w: string) => [w, ...(w.length > 3 && w.endsWith('s') ? [w.slice(0, -1)] : []), ...(w.length > 4 && w.endsWith('es') ? [w.slice(0, -2)] : [])]
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
/** In either language, whatever the case, accents, article or plural. */
export function judge(text: string, word: Word): 'right' | 'near' | 'wrong' {
  const g = plain(text.slice(0, LONGEST)), all = word.all.map(plain), mine = forms(g)
  if (!g) return 'wrong'
  if (all.some(w => forms(w).some(f => mine.includes(f)))) return 'right'
  return all.some(w => w.length >= 4 && distance(g, w) <= (w.length >= 8 ? 2 : 1)) ? 'near' : 'wrong'
}

// ── Sharing ────────────────────────────────────────────────
const hash = (text: string) => { let a = 5381; for (let i = 0; i < text.length; i++) a = (Math.imul(a, 33) ^ text.charCodeAt(i)) >>> 0; return a.toString(36) }
const int = (v: unknown, from: number, to: number): v is number => Number.isSafeInteger(v) && (v as number) >= from && (v as number) <= to
const str = (v: unknown): v is string => typeof v === 'string' && v.length <= 60
/** Without the level: it never changes during a game, and the first version would never agree on it. */
const digest = (s: Doodle) => `${s.g}.${s.n}.${hash(JSON.stringify([s.players, s.turns, s.secs, s.first, s.turn, s.phase, s.kind, s.said.map(x => [x.seat, x.id, x.text, x.near]), s.score, s.last && [s.last.seat, s.last.by, s.last.word?.en, s.last.word?.es]]))}`

export const doodleRules: Rules<Doodle> = {
  merge(a, b) {
    if (a.g !== b.g) return a.g > b.g ? a : b
    const [win, lose] = a.n !== b.n ? (a.n > b.n ? [a, b] : [b, a]) : digest(a) >= digest(b) ? [a, b] : [b, a]
    return win.level === undefined && lose.level !== undefined ? { ...win, level: lose.level } : win
  },
  digest,
  read(raw) {
    const s = raw as Doodle
    if (s?.g === 0) return noDoodle
    const players = readPlayers(s?.players, s?.score?.length ?? 0)
    if (!s || !players || players.length < 2 || !int(s.g, 1, Number.MAX_SAFE_INTEGER) || !int(s.n, 1, 1e6) || !int(s.turns, 1, 20) || !int(s.secs, 10, 600)) return null
    const seats = players.length - 1, l = s.last
    const fine = int(s.first, 0, seats) && int(s.turn, 0, s.turns * players.length) && ['pick', 'draw', 'over'].includes(s.phase)
      && (s.phase === 'over') === (s.turn === s.turns * players.length) && (s.kind === '' || KINDS.includes(s.kind)) && s.score.every(v => int(v, 0, 999))
      && Array.isArray(s.said) && s.said.length <= KEPT && s.said.every(x => int(x?.seat, 0, seats) && int(x.id, 0, 1e6) && str(x.text) && typeof x.near === 'boolean')
      && (l === null || (int(l?.seat, 0, seats) && int(l.by, -1, seats) && (l.word === null || (str(l.word?.en) && str(l.word.es)))))
    return fine ? { g: s.g, n: s.n, players, turns: s.turns, secs: s.secs, ...(LEVELS.includes(s.level!) ? { level: s.level } : {}), first: s.first, turn: s.turn, phase: s.phase, kind: s.kind, said: s.said, score: s.score, last: s.last } : null
  },
}
