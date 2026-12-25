import { CATS, choose, emptyCard, hold, points, roll, type Card, type Cat, type Generala } from './generala-core'

/**
 * Plays for the highest expected total, worked out exactly: for every set of open rows, what the rest of the
 * game is worth. That is small enough to compute on the phone in a moment, once.
 */
const FACES = 6, ALL = (1 << CATS.length) - 1
/** Set once a Generala has been scored, which is what opens Double. A crossed out one does not. */
const SCORED = 1 << CATS.length

/** Dice as counts per face; order never matters. */
type Bag = number[]
const bags: Bag[][] = [0, 1, 2, 3, 4, 5].map(size => {
  const out: Bag[] = [], fill = (face: number, left: number, bag: Bag) => {
    if (face === FACES - 1) { out.push([...bag, left]); return }
    for (let k = 0; k <= left; k++) fill(face + 1, left - k, [...bag, k])
  }
  fill(0, size, [])
  return out
})
const FULL = bags[5], indexOf = new Map(FULL.map((b, i) => [b.join(''), i]))
const factorial = [1, 1, 2, 6, 24, 120]
const chance = (b: Bag) => { const n = b.reduce((p, q) => p + q); return b.reduce((p, k) => p / factorial[k], factorial[n]) / FACES ** n }
const KEEPS = bags.flat()
/** For every way to keep dice: what each result of rolling the rest is, and how likely. */
const AFTER = KEEPS.map(keep => bags[5 - keep.reduce((p, q) => p + q)].map(b => ({ to: indexOf.get(b.map((k, f) => k + keep[f]).join(''))!, p: chance(b) })))
/** For every five dice, which keeps are possible. */
const CAN_KEEP = FULL.map(dice => KEEPS.flatMap((keep, i) => (keep.every((k, f) => k <= dice[f]) ? [i] : [])))
const spread = (b: Bag) => b.flatMap((k, f) => Array<number>(k).fill(f + 1))

/** Points for each five dice, row and "served" or not. */
const open: Card = emptyCard(), made: Card = { ...open, generala: 50 }
const SCORE = [1, 2].map(rolls => FULL.map(b => CATS.map(c => points(c, spread(b), rolls, open))))
const DOUBLE = FULL.map(b => points('double', spread(b), 2, made))
const GENERALA = CATS.indexOf('generala'), LAST = CATS.indexOf('double')
const worth = (dice: number, cat: number, rolls: number, used: number) =>
  cat === LAST ? (used & SCORED ? DOUBLE[dice] : 0) : SCORE[rolls === 1 ? 0 : 1][dice][cat]

const after = (used: number, cat: number, p: number) => used | (1 << cat) | (cat === GENERALA && p ? SCORED : 0)

/** Best row to take now, or null when only crossing out is possible and that is not allowed yet. */
function take(dice: number, rolls: number, used: number, rest: Float64Array) {
  let best: { cat: number; value: number } | null = null
  for (let cat = 0; cat < CATS.length; cat++) {
    if (used & (1 << cat)) continue
    const p = worth(dice, cat, rolls, used)
    if (!p && rolls < 3) continue
    const value = p + rest[after(used, cat, p)]
    if (!best || value > best.value) best = { cat, value }
  }
  return best
}
function turn(used: number, rest: Float64Array) {
  const third = FULL.map((_, d) => take(d, 3, used, rest)!.value)
  const keepValue = (next: number[]) => AFTER.map(results => results.reduce((sum, r) => sum + r.p * next[r.to], 0))
  const after2 = keepValue(third)
  const second = FULL.map((_, d) => Math.max(take(d, 2, used, rest)?.value ?? -1, ...CAN_KEEP[d].map(k => after2[k])))
  const after1 = keepValue(second)
  return { after1, after2, second }
}
/** Expected points still to come for every set of used rows, filled in from the end of the game backwards. */
const rest = new Float64Array(2 * SCORED)
let pending = 2 * SCORED - 1
function work(until: () => boolean) {
  for (; pending >= 0 && !until(); pending--) {
    // Nothing left to fill, or a Generala scored in a row that is still open: worth nothing, or impossible.
    if ((pending & ALL) === ALL || (pending & SCORED && !(pending & (1 << GENERALA)))) continue
    const { after1 } = turn(pending, rest)
    let sum = 0
    FULL.forEach((b, d) => { sum += chance(b) * Math.max(take(d, 1, pending, rest)?.value ?? -1, ...CAN_KEEP[d].map(k => after1[k])) })
    rest[pending] = sum
  }
  return pending < 0
}
/** Works for a few milliseconds and says whether it has finished, so that a phone never freezes over it. */
export function prepare(ms = 6): boolean {
  const end = performance.now() + ms
  return work(() => performance.now() > end)
}
function futures(): Float64Array { work(() => false); return rest }
export const expectedTotal = () => futures()[0]

export type Plan = { take: Cat } | { keep: number[] }
export function plan(s: Generala): Plan {
  const rest = futures(), card = s.cards[s.turn], used = CATS.reduce((m, c, i) => (card[c] === null ? m : after(m, i, card[c]!)), 0)
  const bag = Array.from({ length: FACES }, (_, f) => s.dice.filter(d => d === f + 1).length), d = indexOf.get(bag.join(''))!
  const now = take(d, s.roll, used, rest)
  if (s.roll === 3) return { take: CATS[now!.cat] }
  const later = turn(used, rest)[s.roll === 1 ? 'after1' : 'after2']
  // Keeping all five is not a roll; taking a row covers that case.
  const keep = CAN_KEEP[d].filter(k => KEEPS[k].reduce((p, q) => p + q) < 5).reduce((a, b) => (later[b] > later[a] ? b : a))
  return now && now.value >= later[keep] ? { take: CATS[now.cat] } : { keep: KEEPS[keep] }
}

/** One visible step at a time: put a die aside, release one, roll, or take a row. */
export function step(s: Generala, random: () => number = Math.random): Generala {
  if (s.roll === 0) return roll(s, random)
  const p = plan(s)
  if ('take' in p) return choose(s, p.take)
  const left = [...p.keep], want = s.dice.map(() => false)
  // Dice already aside go first, so equal ones are not swapped for show.
  for (const aside of [true, false]) s.dice.forEach((d, i) => { if (s.held[i] === aside && left[d - 1] > 0) { left[d - 1]--; want[i] = true } })
  const wrong = want.findIndex((w, i) => w !== s.held[i])
  return wrong < 0 ? roll(s, random) : hold(s, wrong)
}
