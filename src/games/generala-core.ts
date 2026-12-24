import type { Role } from '../net/crypto'
import type { Rules } from './sync'

/** Same rules as generala-v4 in html-games. */
export const CATS = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'straight', 'full', 'poker', 'generala', 'double'] as const
export type Cat = (typeof CATS)[number]
export type Card = Record<Cat, number | null>

export interface Generala {
  /** Game number, then move number. The higher pair wins, and only the player in turn makes moves. */
  g: number
  n: number
  first: Role
  turn: Role
  roll: number
  dice: number[]
  held: boolean[]
  cards: [Card, Card]
}
export const nothing: Generala = { g: 0, n: 0, first: 0, turn: 0, roll: 0, dice: [1, 1, 1, 1, 1], held: [false, false, false, false, false], cards: [emptyCard(), emptyCard()] }

function emptyCard(): Card { return Object.fromEntries(CATS.map(c => [c, null])) as Card }
export function newGame(g: number, first: Role): Generala {
  return { ...nothing, g, first, turn: first, cards: [emptyCard(), emptyCard()] }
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
    default: return five && card.generala !== null ? 100 : 0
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
  if (p === null) return s
  const cards = [...s.cards] as [Card, Card]
  cards[s.turn] = { ...cards[s.turn], [cat]: p }
  return moved(s, { cards, turn: s.turn === 0 ? 1 : 0, roll: 0, held: [false, false, false, false, false] })
}

const int = (v: unknown, lo: number, hi: number) => Number.isSafeInteger(v) && (v as number) >= lo && (v as number) <= hi
export const generalaRules: Rules<Generala> = {
  merge: (a, b) => (b.g > a.g || (b.g === a.g && b.n > a.n) ? b : a),
  digest: s => `${s.g}.${s.n}`,
  read(raw) {
    const s = raw as Generala
    const ok = s && int(s.g, 0, Number.MAX_SAFE_INTEGER) && int(s.n, 0, 1e6) && int(s.turn, 0, 1) && int(s.first, 0, 1) && int(s.roll, 0, 3)
      && s.dice?.length === 5 && s.dice.every(d => int(d, 1, 6)) && s.held?.length === 5 && s.held.every(h => typeof h === 'boolean')
      && s.cards?.length === 2 && s.cards.every(c => c && CATS.every(k => c[k] === null || int(c[k], 0, 100)))
    return ok ? s : null
  },
}
