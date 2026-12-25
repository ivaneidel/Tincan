import { allowed, answering, bestClaim, envidoOf, envidoPoints, handWinner, move, speaker, strength, TARGET, teamOf, type Call, type Hand, type Move, type Truco } from './truco-core'

/**
 * Plays truco for two. It is given its own three cards and the public state, nothing else. It imagines many hands
 * the other could hold, given what they played and said, and compares moves by the chance of winning the match.
 */
const SAMPLES = 220

/** Chance of winning the match when I need `a` points and the other needs `b`, with hands of typical sizes. */
const SIZES = [[1, 0.45], [2, 0.33], [3, 0.12], [4, 0.1]]
const MATCH = (() => {
  const w = Array.from({ length: TARGET + 1 }, () => Array<number>(TARGET + 1).fill(0))
  for (let a = 0; a <= TARGET; a++) for (let b = 0; b <= TARGET; b++) {
    w[a][b] = a === 0 ? 1 : b === 0 ? 0 : SIZES.reduce((sum, [n, p]) => sum + (p / 2) * (w[Math.max(0, a - n)][b] + w[a][Math.max(0, b - n)]), 0)
  }
  return w
})()

interface Guess { cards: number[]; weight: number; envido: number }

const top = (cards: number[]) => { const s = cards.map(strength).sort((a, b) => b - a); return (s[0] ?? 0) + (s[1] ?? 0) / 2 }

/** Who wins the hand if both play perfectly with open cards. True when it is `me`. */
function wins(h: Hand, me: number, mine: number[], theirs: number[]): boolean {
  const trick = h.tricks[h.tricks.length - 1], myTurn = h.turn === me, cards = myTurn ? mine : theirs
  for (const card of cards) if (after(h, me, mine, theirs, card, trick) === myTurn) return myTurn
  return !myTurn
}
function after(h: Hand, me: number, mine: number[], theirs: number[], card: number, trick = h.tricks[h.tricks.length - 1]): boolean {
  const seat = h.turn, myTurn = seat === me, other = h.seats[0] === seat ? h.seats[1] : h.seats[0], plays = [...trick.plays, { seat, card }]
  const m = myTurn ? mine.filter(c => c !== card) : mine, t = myTurn ? theirs : theirs.filter(c => c !== card)
  if (plays.length < 2) return wins({ ...h, turn: other, tricks: [...h.tricks.slice(0, -1), { plays, winner: null }] }, me, m, t)
  const d = strength(plays[0].card) - strength(plays[1].card), winner = d === 0 ? -1 : plays[d > 0 ? 0 : 1].seat
  const done = { ...h, tricks: [...h.tricks.slice(0, -1), { plays, winner }] }, over = handWinner(done)
  if (over !== null) return over === teamOf(me)
  const lead = winner < 0 ? h.lead : winner
  return wins({ ...done, lead, turn: lead, tricks: [...done.tricks, { plays: [], winner: null }] }, me, m, t)
}

/** Hands the other could hold. Those that fit how they have been calling weigh more. */
function guesses(s: Truco, me: number, mine: number[], random: () => number): Guess[] {
  const h = s.hand!, them = h.seats.find(x => x !== me)!, seen = h.tricks.flatMap(t => t.plays), played = seen.filter(p => p.seat === them).map(p => p.card)
  const pool = Array.from({ length: 40 }, (_, i) => i).filter(c => !mine.includes(c) && !seen.some(p => p.card === c))
  const claim = h.envido.claims.find(c => c.seat === them), my = envidoOf(mine), mano = h.seats[0] === me
  const called = h.said.filter(x => x.seat === them), envidos = called.filter(x => x.what === 'envido' || x.what === 'real' || x.what === 'falta').length
  const trucos = called.filter(x => x.what === 'truco' || x.what === 'retruco' || x.what === 'vale4').length
  const fits = (v: number) => (claim ? (claim.v >= 0 ? v === claim.v : mano ? v <= my : v < my) : true)
  const out: Guess[] = []
  // Some claims leave few possible hands, so look longer before settling for any.
  for (let i = 0; i < SAMPLES * 40 && out.length < SAMPLES; i++) {
    const deck = [...pool], cards: number[] = []
    while (cards.length < 3 - played.length) cards.push(deck.splice(Math.floor(random() * deck.length), 1)[0])
    const v = envidoOf([...played, ...cards])
    if (!fits(v) && i < SAMPLES * 38) continue
    let weight = 1
    if (!claim && envidos) weight *= (v >= 27 ? 0.95 : v >= 24 ? 0.5 : v >= 20 ? 0.15 : 0.07) * (envidos > 1 && v < 28 ? 0.3 : 1)
    const force = top([...played, ...cards])
    for (let k = 0; k < trucos; k++) weight *= force >= 16 ? 0.9 : force >= 13 ? 0.5 : 0.14
    out.push({ cards, weight, envido: v })
  }
  return out
}

export function decide(s: Truco, me: number, mine: number[], random: () => number = Math.random): Move | null {
  const h = s.hand, can = allowed(s, me)
  if (!h || !can.size) return null
  const them = h.seats.find(x => x !== me)!, us = teamOf(me), my = envidoOf(mine), mano = h.seats[0] === me
  const left = mine.filter(c => !h.tricks.some(t => t.plays.some(p => p.card === c)))

  if (speaker(h) === me) {
    const best = bestClaim(h)
    return best && (mano ? best.v > my : best.v >= my) ? { a: 'buenas' } : { a: 'points', v: my }
  }
  const all = guesses(s, me, mine, random), weight = all.reduce((sum, g) => sum + g.weight, 0)
  const mean = (f: (g: Guess) => number) => all.reduce((sum, g) => sum + g.weight * f(g), 0) / weight
  /** Chance of the match after `n` points for me (positive) or for the other (negative). */
  const chance = (n: number, score = s.score) => {
    const a = Math.min(TARGET, score[us] + Math.max(0, n)), b = Math.min(TARGET, score[1 - us] + Math.max(0, -n))
    return MATCH[TARGET - a][TARGET - b]
  }
  const beats = (g: Guess) => (mano ? my >= g.envido : my > g.envido)
  type Option = { m: Move; value: number }
  const best = (options: Option[]) => options.reduce((a, b) => (b.value > a.value ? b : a))

  // ── Envido ─────────────────────────────────────────────
  const settle = (t: Truco) => { const win = envidoPoints(t, us), lose = envidoPoints(t, 1 - us); return mean(g => (beats(g) ? chance(win) : chance(-lose))) }
  const propose = (call: Call): Option => {
    const t = move(s, me, { a: 'envido', call }), refused = move(t, them, { a: 'no' }), gain = refused.score[us] - s.score[us]
    const win = envidoPoints(t, us), lose = envidoPoints(t, 1 - us), dares = call === 'envido' ? 24 : call === 'real' ? 27 : 29
    // They are not always sensible, so now and then even a poor hand is assumed to accept.
    return { m: { a: 'envido', call }, value: mean(g => { const yes = beats(g) ? chance(win) : chance(-lose); return g.envido >= dares ? yes : 0.85 * chance(gain) + 0.15 * yes }) }
  }
  const calls = (['envido', 'real', 'falta'] as Call[]).filter(c => can.has(c))
  if (h.envido.open) {
    const no = move(s, me, { a: 'no' })
    return best([{ m: { a: 'quiero' }, value: settle(s) }, { m: { a: 'no' }, value: chance(-(no.score[1 - us] - s.score[1 - us])) }, ...calls.map(propose)]).m
  }
  if (calls.length && (h.turn === me || h.truco.asked)) {
    const o = best(calls.map(propose))
    // A small, changing margin, so that the same cards are not always played the same way.
    if (o.value > chance(0) + 0.004 + random() * 0.012) return o.m
  }

  // ── Truco and cards ────────────────────────────────────
  // An envido still to be paid is as good as paid: it counts before truco.
  const paid = [...s.score]
  if (h.envido.won >= 0 && !h.envido.paid) paid[h.envido.won] = Math.min(TARGET, paid[h.envido.won] + envidoPoints(s, h.envido.won))
  const at = (n: number) => chance(n, paid), level = h.truco.level, stay = random()
  const good = new Map(all.map(g => [g, wins(h, me, left, g.cards)]))
  const accepts = (g: Guess) => { const first = h.tricks[0].winner; return top(g.cards) >= (first === them ? 9 : first === me ? 15 : 12.5) }
  const raise = (points: number, refused: number): Option => ({ m: { a: 'truco' }, value: mean(g => { const yes = good.get(g) ? at(points) : at(-points); return accepts(g) ? yes : 0.85 * at(refused) + 0.15 * yes }) })
  if (answering(h) === us) {
    const n = h.truco.asked + 1
    return best([
      { m: { a: 'quiero' }, value: mean(g => (good.get(g) ? at(n) : at(-n))) }, { m: { a: 'no' }, value: at(-h.truco.asked) },
      ...(can.has('truco') ? [{ ...raise(n + 1, n) }].map(o => ({ ...o, value: o.value - 0.01 })) : []),
    ]).m
  }
  if (h.turn !== me || !can.has('play')) return null
  if (can.has('truco')) {
    const quiet = mean(g => (good.get(g) ? at(level + 1) : at(-(level + 1)))), loud = raise(level + 2, level + 1)
    if (loud.value > quiet + 0.012 + stay * 0.02) return loud.m
  }
  // Among cards that do equally well, spend the weakest.
  const rated = left.map(card => ({ card, value: mean(g => (after(h, me, left, g.cards, card) ? 1 : 0)) })), peak = Math.max(...rated.map(r => r.value))
  const pick = rated.filter(r => r.value >= peak - 0.02).sort((a, b) => strength(a.card) - strength(b.card))[0]
  return { a: 'play', card: pick.card }
}
