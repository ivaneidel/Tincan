import { readPlayers, type Rules } from './sync'

/** Same rules as generala-v4 in html-games, except that Double needs a Generala really scored, not crossed out. */
export const CATS = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'straight', 'full', 'poker', 'generala', 'double'] as const
export type Cat = (typeof CATS)[number]
export type Card = Record<Cat, number | null>

export interface Generala {
  /** Game number, then move number. The higher pair wins, and only the player in turn makes moves. */
  g: number
  n: number
  /** Who sits where; `first`, `turn` and `cards` go by seat. */
  players: string[]
  first: number
  turn: number
  roll: number
  dice: number[]
  held: boolean[]
  cards: Card[]
}
export const nothing: Generala = { g: 0, n: 0, players: [], first: 0, turn: 0, roll: 0, dice: [1, 1, 1, 1, 1], held: [false, false, false, false, false], cards: [] }

export function emptyCard(): Card { return Object.fromEntries(CATS.map(c => [c, null])) as Card }
export function newGame(g: number, players: string[], first: number): Generala {
  return { ...nothing, g, players, first, turn: first, cards: players.map(emptyCard) }
}

export function points(cat: Cat, dice: number[], roll: number, card: Card): number {
  const count = (v: number) => dice.filter(d => d === v).length
  const counts = [1, 2, 3, 4, 5, 6].map(count), served = roll === 1 ? 5 : 0
  const upper = CATS.indexOf(cat)
  if (upper < 6) return counts[upper] * (upper + 1)
  const five = counts.includes(5)
  switch (cat) {
    case 'straight': return /^(12345|23456)$/.test([...dice].sort().join('')) ? 20 + served : 0
    case 'full': return counts.includes(3) && counts.includes(2) ? 30 + served : 0
    case 'poker': return counts.some(c => c >= 4) ? 40 + served : 0
    case 'generala': return five ? (roll === 1 ? 60 : 50) : 0
    default: return five && card.generala ? 100 : 0
  }
}

/** What a category is worth now, 0 if it can only be crossed out, or null if it cannot be chosen yet. */
export function option(s: Generala, cat: Cat): number | null {
  const card = s.cards[s.turn]
  if (s.roll === 0 || card[cat] !== null) return null
  const p = points(cat, s.dice, s.roll, card)
  return p > 0 || s.roll === 3 ? p : null
}

export const total = (c: Card) => CATS.reduce((sum, k) => sum + (c[k] ?? 0), 0)
export const isOver = (s: Generala) => s.g > 0 && s.cards.every(c => CATS.every(k => c[k] !== null))

const moved = (s: Generala, change: Partial<Generala>): Generala => ({ ...s, ...change, n: s.n + 1 })

export function roll(s: Generala, random: () => number = Math.random): Generala {
  if (s.g === 0 || s.roll >= 3 || isOver(s) || (s.roll > 0 && s.held.every(Boolean))) return s
  return moved(s, { roll: s.roll + 1, dice: s.dice.map((d, i) => (s.roll > 0 && s.held[i] ? d : 1 + Math.floor(random() * 6))) })
}
export function hold(s: Generala, i: number): Generala {
  if (s.roll === 0 || s.roll >= 3) return s
  return moved(s, { held: s.held.map((h, j) => (j === i ? !h : h)) })
}
export function choose(s: Generala, cat: Cat): Generala {
  const p = option(s, cat)
  return p === null ? s : fillRow(s, cat, p)
}
/** For someone who left: their turn passes and their cheapest open row is crossed out, so the game can still end. */
export function skip(s: Generala): Generala {
  const cat = CATS.find(c => s.cards[s.turn]?.[c] === null)
  return cat ? fillRow(s, cat, 0) : s
}
function fillRow(s: Generala, cat: Cat, p: number): Generala {
  const cards = s.cards.map((c, i) => (i === s.turn ? { ...c, [cat]: p } : c))
  return moved(s, { cards, turn: (s.turn + 1) % s.players.length, roll: 0, held: [false, false, false, false, false] })
}

const int = (v: unknown, lo: number, hi: number) => Number.isSafeInteger(v) && (v as number) >= lo && (v as number) <= hi
const content = (s: Generala) => JSON.stringify([s.players, s.first, s.turn, s.roll, s.dice, s.held, s.cards.map(c => CATS.map(k => c[k]))])
function hash(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}
export const generalaRules: Rules<Generala> = {
  // Skipping someone who is just coming back can make two different moves with one number.
  // Any fixed rule will do then, as long as every phone picks the same one.
  merge: (a, b) => (a.g !== b.g ? (b.g > a.g ? b : a) : a.n !== b.n ? (b.n > a.n ? b : a) : content(b) > content(a) ? b : a),
  digest: s => `${s.g}.${s.n}.${hash(content(s))}`,
  read(raw) {
    const s = raw as Generala, players = readPlayers(s?.players, s?.cards?.length ?? 0), last = (s?.cards?.length ?? 0) - 1
    if (s && s.g === 0) return nothing
    const ok = s && players && last > 0 && int(s.g, 1, Number.MAX_SAFE_INTEGER) && int(s.n, 0, 1e6) && int(s.turn, 0, last) && int(s.first, 0, last) && int(s.roll, 0, 3)
      && s.dice?.length === 5 && s.dice.every(d => int(d, 1, 6)) && s.held?.length === 5 && s.held.every(h => typeof h === 'boolean')
      && s.cards.every(c => c && CATS.every(k => c[k] === null || int(c[k], 0, 100)))
    return ok ? { ...s, players: players! } : null
  },
}
