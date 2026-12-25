import { expect, test } from 'vitest'
import { expectedTotal, prepare, step } from '../src/games/generala-bot'
import { CATS, choose, isOver, newGame, option, roll, total, type Generala } from '../src/games/generala-core'
import { decide } from '../src/games/truco-bot'
import { allowed, CLAIMS, dealHands, envidoOf, move, strength, throwKings, type Move, type Truco } from '../src/games/truco-core'

// mulberry32: the cheap generator used elsewhere repeats too soon for statistics.
const rng = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }

/** Takes the best row after each roll and never thinks ahead, like a hasty beginner. */
function greedy(s: Generala, random: () => number): Generala {
  if (s.roll === 0) return roll(s, random)
  const rows = CATS.map(c => ({ c, p: option(s, c) })).filter(r => r.p !== null).sort((a, b) => b.p! - a.p!)
  return rows.length && (rows[0].p! >= 15 || s.roll === 3) ? choose(s, rows[0].c) : roll(s, random)
}
test('Generala: the machine finishes games legally, scores what it computes, and beats a beginner', () => {
  let slices = 0
  while (!prepare(6)) slices++
  expect(slices, 'done in slices, not in one go').toBeGreaterThan(5)
  const random = rng(1), hope = expectedTotal()
  let sum = 0, won = 0
  const games = 120
  for (let i = 0; i < games; i++) {
    let s = newGame(i + 1, ['0', '1'], i % 2)
    for (let k = 0; !isOver(s); k++) { const t = s.turn === 0 ? step(s, random) : greedy(s, random); expect(t).not.toBe(s); s = t; expect(k).toBeLessThan(600) }
    const [a, b] = s.cards.map(total)
    sum += a; if (a > b) won++
  }
  console.log(`GENERALA expected ${hope.toFixed(1)}, got ${(sum / games).toFixed(1)}, won ${won}/${games}`)
  expect(Math.abs(sum / games - hope)).toBeLessThan(15); expect(won / games).toBeGreaterThan(0.85)
}, 60_000)

type Brain = (s: Truco, me: number, cards: number[], random: () => number) => Move | null
const machine: Brain = decide
/** Legal but thoughtless. */
const dice: Brain = (s, me, cards, random) => {
  const can = [...allowed(s, me)].filter(a => a !== 'mazo'), left = cards.filter(c => !s.hand!.tricks.some(t => t.plays.some(p => p.card === c)))
  if (can.includes('play') && random() < 0.8) return { a: 'play', card: left[Math.floor(random() * left.length)] }
  const a = can[Math.floor(random() * can.length)]
  if (!a) return null
  return a === 'envido' || a === 'real' || a === 'falta' ? { a: 'envido', call: a } : a === 'points' ? { a, v: envidoOf(cards) } : a === 'play' ? { a, card: left[0] } : ({ a } as Move)
}
/** Sensible rules of thumb: calls with good cards, folds bad ones, plays the lowest card that wins. */
const cautious: Brain = (s, me, cards) => {
  const can = allowed(s, me), h = s.hand!, v = envidoOf(cards), left = cards.filter(c => !h.tricks.some(t => t.plays.some(p => p.card === c))).sort((a, b) => strength(a) - strength(b))
  const power = left.filter(c => strength(c) >= 9).length + (h.tricks[0].winner === me ? 1 : 0)
  if (can.has('points')) return can.has('buenas') && h.envido.claims.some(c => c.v > v) ? { a: 'buenas' } : { a: 'points', v }
  if (h.envido.open) return !can.has('quiero') ? null : v >= (h.envido.calls.includes('falta') ? 31 : 26) ? { a: 'quiero' } : { a: 'no' }
  if (can.has('envido') && v >= 27) return { a: 'envido', call: v >= 31 && can.has('real') ? 'real' : 'envido' }
  if (h.truco.asked) return can.has('quiero') ? (power >= h.truco.asked ? { a: 'quiero' } : { a: 'no' }) : null
  if (can.has('truco') && power >= 2 + h.truco.level && h.turn === me) return { a: 'truco' }
  if (!can.has('play')) return null
  const rival = h.tricks.at(-1)!.plays[0]
  return { a: 'play', card: (rival ? left.find(c => strength(c) > strength(rival.card)) : left.at(-1)) ?? left[0] }
}
function match(brains: [Brain, Brain], random: () => number): number {
  let s = throwKings(1, ['0', '1'], random), hands: number[][] = []
  for (let k = 0; k < 5000; k++) {
    if (s.phase === 'over') return s.score[0] > s.score[1] ? 0 : 1
    if (s.phase === 'kings' || s.phase === 'end') { s = move(s, (s.dealer + (s.k ? 1 : 0)) % 2, { a: 'next' }); hands = dealHands(2, random); continue }
    if (s.phase === 'show') { const c = s.hand!.envido.seat; s = move(s, c, { a: 'show', cards: hands[c] }); continue }
    const before = s
    for (const me of [s.hand!.turn, 1 - s.hand!.turn]) { const m = brains[me](s, me, hands[me], random); if (m) { const t = move(s, me, m); expect(t, JSON.stringify(m)).not.toBe(s); s = t; break } }
    expect(s, 'someone can always move').not.toBe(before)
  }
  throw new Error('the match never ended')
}
for (const [name, brain, games, least] of [['a thoughtless player', dice, 60, 0.85], ['a cautious player', cautious, 160, 0.55]] as [string, Brain, number, number][]) test(`Truco: the machine beats ${name}`, () => {
  const random = rng(7)
  let won = 0
  for (let i = 0; i < games; i++) won += i % 2 ? (match([machine, brain], random) === 0 ? 1 : 0) : match([brain, machine], random) === 1 ? 1 : 0
  console.log(`TRUCO against ${name}: won ${won}/${games}`)
  expect(won / games).toBeGreaterThan(least)
}, 120_000)
test('Truco: the machine never lies about its points and never claims what the rules forbid', () => {
  const random = rng(9)
  for (let i = 0; i < 300; i++) {
    let s = move(throwKings(1, ['0', '1'], random), 0, { a: 'next' }); const hands = dealHands(2, random)
    s = move(move(s, 1, { a: 'envido', call: 'envido' }), 0, { a: 'quiero' })
    const m = decide(s, 1, hands[1], random)!; expect(m).toEqual({ a: 'points', v: envidoOf(hands[1]) }); s = move(s, 1, { a: 'points', v: CLAIMS[Math.floor(random() * CLAIMS.length)] })
    const n = decide(s, 0, hands[0], random)!; expect(n.a === 'buenas' || (n.a === 'points' && n.v === envidoOf(hands[0]))).toBe(true)
  }
})
