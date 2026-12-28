import { describe, expect, test } from 'vitest'
import { allowed, answering, bestClaim, cardOf, CLAIMS, dealHands, dealKey, envidoOf, move, nextDealer, noTruco, numberOf, redeal, signsFor, speaker, strength, TARGET, teamOf, throwKings, trucoRules, type Move, type Truco } from '../src/games/truco-core'
import { Synced } from '../src/games/sync'

const rng = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
const IDS = ['a', 'b', 'c', 'd', 'e', 'f']
const C = cardOf
/** A dealt hand: seat 0 dealt, so seat 1 is mano. */
const start = (n: number, over: Partial<Truco> = {}) => move({ ...throwKings(1, IDS.slice(0, n), rng(3)), ...over }, 0, { a: 'next' })
const run = (s: Truco, ...moves: [number, Move][]) => moves.reduce((x, [seat, m]) => { const y = move(x, seat, m); expect(y, `${seat} ${JSON.stringify(m)} is allowed`).not.toBe(x); return y }, s)
const play = (seat: number, card: number): [number, Move] => [seat, { a: 'play', card }]
const E = (seat: number, call: 'envido' | 'real' | 'falta' = 'envido'): [number, Move] => [seat, { a: 'envido', call }]
const Q = (seat: number): [number, Move] => [seat, { a: 'quiero' }], NO = (seat: number): [number, Move] => [seat, { a: 'no' }], T = (seat: number): [number, Move] => [seat, { a: 'truco' }]
const P = (seat: number, v: number): [number, Move] => [seat, { a: 'points', v }]

describe('cards', () => {
  test('order of the cards', () => {
    const order = [C(1, 'espada'), C(1, 'basto'), C(7, 'espada'), C(7, 'oro'), C(3, 'copa'), C(2, 'oro'), C(1, 'copa'), C(12, 'oro'), C(11, 'basto'), C(10, 'copa'), C(7, 'basto'), C(6, 'espada'), C(5, 'oro'), C(4, 'copa')]
    expect(order.map(strength)).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]); expect(strength(C(1, 'oro'))).toBe(8); expect(strength(C(7, 'copa'))).toBe(4)
  })
  test('envido points', () => {
    expect(envidoOf([C(7, 'oro'), C(6, 'oro'), C(1, 'copa')])).toBe(33); expect(envidoOf([C(12, 'oro'), C(11, 'oro'), C(4, 'copa')])).toBe(20)
    expect(envidoOf([C(6, 'oro'), C(3, 'oro'), C(2, 'oro')])).toBe(29); expect(envidoOf([C(12, 'oro'), C(7, 'copa'), C(4, 'basto')])).toBe(7); expect(envidoOf([C(12, 'oro'), C(11, 'copa'), C(10, 'basto')])).toBe(0)
  })
  test('every hand has three cards and none is repeated', () => { for (let i = 0; i < 50; i++) expect(new Set(dealHands(6, rng(i)).flat()).size).toBe(18) })
})
test('signs: the traditional ones, for the cards still in hand', () => {
  const all = [C(1, 'espada'), C(7, 'oro'), C(3, 'copa')]
  expect(signsFor(all, all, true)).toEqual(['brows', 'left', 'bite']); expect(signsFor(all, [C(3, 'copa')], false)).toEqual(['bite'])
  const nose = [C(7, 'espada'), C(6, 'espada'), C(1, 'basto')]; expect(signsFor(nose, nose, true)).toEqual(['wink', 'right', 'nose']); expect(signsFor(nose, nose, false)).toEqual(['wink', 'right'])
  const two = [C(2, 'oro'), C(1, 'copa'), C(4, 'basto')]; expect(signsFor(two, two, true)).toEqual(['kiss', 'open']); const bad = [C(4, 'oro'), C(5, 'copa'), C(10, 'basto')]; expect(signsFor(bad, bad, true)).toEqual(['blind'])
})
describe('throwing kings', () => {
  test('the first half to get a king play together, and the first one deals', () => {
    for (const n of [2, 4, 6]) for (let i = 0; i < 100; i++) {
      const s = throwKings(1, IDS.slice(0, n), rng(i)), got = s.kings.filter(k => numberOf(k.card) === 12).map(k => k.seat)
      expect(got).toEqual([0, 2, 4].slice(0, n / 2)); expect([...s.players].sort()).toEqual(IDS.slice(0, n)); expect(nextDealer(s)).toBe(0); expect(numberOf(s.kings.at(-1)!.card)).toBe(12)
    }
  })
  test('teams come out at random', () => { const mates = new Set(Array.from({ length: 60 }, (_, i) => throwKings(1, IDS.slice(0, 4), rng(i * 77)).players).map(p => p[p.indexOf('a') ^ 2])); expect(mates.size).toBe(3) })
})
describe('tricks', () => {
  const [hi, mid, lo] = [C(1, 'espada'), C(3, 'oro'), C(4, 'oro')]
  test('two tricks win, and the winner leads', () => {
    let s = run(start(2), play(1, lo), play(0, mid)); expect(s.hand!.turn).toBe(0)
    s = run(s, play(0, hi), play(1, C(4, 'copa'))); expect([s.phase, s.score]).toEqual(['end', [1, 0]]); expect(s.note!.truco).toEqual({ team: 0, points: 1 })
  })
  test('ties: first tied, second decides; second tied, first decides', () => {
    expect(run(start(2), play(1, C(3, 'copa')), play(0, C(3, 'basto')), play(1, lo), play(0, hi)).score).toEqual([1, 0])
    expect(run(start(2), play(1, hi), play(0, lo), play(1, C(3, 'copa')), play(0, C(3, 'basto'))).score).toEqual([0, 1])
  })
  test('third tied goes to whoever won the first, and three ties to the mano', () => {
    expect(run(start(2), play(1, lo), play(0, hi), play(0, C(5, 'oro')), play(1, C(6, 'oro')), play(1, C(2, 'oro')), play(0, C(2, 'copa'))).score).toEqual([1, 0])
    expect(run(start(2), play(1, C(3, 'copa')), play(0, C(3, 'basto')), play(1, C(2, 'copa')), play(0, C(2, 'basto')), play(1, C(4, 'copa')), play(0, C(4, 'basto'))).score).toEqual([0, 1])
  })
  test('with four, equal cards of partners are not a tie, and after a tie the same player leads', () => {
    let s = run(start(4), play(1, C(3, 'copa')), play(2, lo), play(3, C(3, 'oro')), play(0, C(4, 'copa'))); expect([s.hand!.tricks[0].winner, s.hand!.turn]).toEqual([1, 1])
    s = run(start(4), play(1, C(3, 'copa')), play(2, C(3, 'oro')), play(3, lo), play(0, C(4, 'copa'))); expect([s.hand!.tricks[0].winner, s.hand!.turn]).toEqual([-1, 1])
  })
  test('nobody plays out of turn or while an answer is due', () => {
    const s = start(2); expect(move(s, 0, { a: 'play', card: hi })).toBe(s); const t = run(s, T(1)); expect(move(t, 1, { a: 'play', card: hi })).toBe(t); expect(answering(t.hand!)).toBe(0)
  })
})
describe('truco', () => {
  test('refused and accepted values, and who may raise', () => {
    expect(run(start(2), T(1), NO(0)).score).toEqual([0, 1]); expect(run(start(2), T(1), T(0), NO(1)).score).toEqual([2, 0]); expect(run(start(2), T(1), T(0), T(1), NO(0)).score).toEqual([0, 3])
    const s = run(start(2), T(1), Q(0)); expect(allowed(s, 1).has('truco')).toBe(false); expect(allowed(s, 0).has('truco')).toBe(true)
    const full = run(start(2), T(1), T(0), T(1), Q(0)); expect(allowed(full, 0).has('truco')).toBe(false)
    expect(run(full, play(1, C(1, 'espada')), play(0, C(4, 'oro')), play(1, C(1, 'basto')), play(0, C(4, 'copa'))).score).toEqual([0, 4])
  })
  test('going to the deck', () => {
    expect(run(start(2), [1, { a: 'mazo' }]).score).toEqual([1, 0]); expect(run(start(2), T(1), Q(0), [1, { a: 'mazo' }]).score).toEqual([2, 0])
    let s = run(start(4), [1, { a: 'mazo' }]); expect([s.phase, s.hand!.turn]).toEqual(['play', 2])
    s = run(s, play(2, 1), [3, { a: 'mazo' }]); expect([s.phase, s.score]).toEqual(['end', [1, 0]])
  })
})
describe('envido', () => {
  const cards = [C(7, 'oro'), C(6, 'oro'), C(4, 'copa')]
  test('values refused', () => {
    const score = (...m: [number, Move][]) => run(start(2), ...m).score
    expect(score(E(1), NO(0))).toEqual([0, 1]); expect(score(E(1, 'real'), NO(0))).toEqual([0, 1]); expect(score(E(1, 'falta'), NO(0))).toEqual([0, 1])
    expect(score(E(1), E(0), NO(1))).toEqual([2, 0]); expect(score(E(1), E(0, 'real'), NO(1))).toEqual([2, 0]); expect(score(E(1), E(0), E(1, 'real'), NO(0))).toEqual([0, 4]); expect(score(E(1), E(0), E(1, 'real'), E(0, 'falta'), NO(1))).toEqual([7, 0])
  })
  test('declared points are checked at the end, and a lie pays the others', () => {
    const say = (v: number) => run(start(2), E(1), E(0, 'real'), Q(1), P(1, v), [0, { a: 'buenas' }], [1, { a: 'mazo' }])
    const s = say(33); expect(s.phase).toBe('show'); expect(s.score).toEqual([0, 0])
    expect(run(s, [1, { a: 'show', cards }]).score).toEqual([1, 5]); const lie = run(say(32), [1, { a: 'show', cards }]); expect(lie.score).toEqual([6, 0]); expect(lie.note!.envido!.honest).toBe(false)
    expect(move(s, 0, { a: 'show', cards })).toBe(s)
  })
  test('the hand shown must match the cards played', () => {
    const s = run(start(2), E(1), Q(0), P(1, 33), [0, { a: 'buenas' }], play(1, C(5, 'basto')), play(0, C(1, 'espada')), [0, { a: 'mazo' }]); expect(s.phase).toBe('show')
    expect(move(s, 1, { a: 'show', cards })).toBe(s); expect(run(s, [1, { a: 'show', cards: [C(5, 'basto'), C(7, 'oro'), C(6, 'oro')] }]).phase).toBe('end')
  })
  test('speaking order with four: the mano first, partners of the best stay quiet, ties go to the mano side', () => {
    let s = run(start(4), E(1), Q(2)); expect(speaker(s.hand!)).toBe(1); expect(allowed(s, 1).has('buenas')).toBe(false)
    s = run(s, P(1, 28)); expect(speaker(s.hand!)).toBe(2); s = run(s, [2, { a: 'buenas' }]); expect(speaker(s.hand!)).toBe(0)
    s = run(s, P(0, 31)); expect(speaker(s.hand!)).toBe(3); s = run(s, P(3, 31)); expect(bestClaim(s.hand!)!.seat).toBe(3); expect([s.hand!.envido.won, s.phase]).toEqual([1, 'play'])
  })
  test('it comes before truco, but not after playing or accepting truco', () => {
    let s = run(start(2), T(1), E(0), Q(1), P(1, 20), P(0, 27)); expect(answering(s.hand!)).toBe(0); expect(allowed(s, 0).has('envido')).toBe(false); s = run(s, NO(0)); expect([s.phase, s.hand!.envido.won]).toEqual(['show', 0])
    expect(allowed(run(start(2), T(1), Q(0)), 0).has('envido')).toBe(false); const p = run(start(2), play(1, 0)); expect([allowed(p, 1).has('envido'), allowed(p, 0).has('envido')]).toEqual([false, true])
  })
  test('falta envido: the game in malas, what the leader needs in buenas', () => {
    const go = (score: number[]) => run(start(2, { score }), E(1, 'falta'), Q(0), P(1, 33), [0, { a: 'buenas' }])
    const s = go([14, 3]); expect(s.phase).toBe('show'); expect(run(s, [1, { a: 'show', cards }])).toMatchObject({ phase: 'over', score: [14, 30] })
    expect(run(go([20, 3]), [1, { a: 'mazo' }], [1, { a: 'show', cards }]).score).toEqual([21, 13])
  })
  test('envido counts first: it wins the game before truco is added', () => {
    const s = run(start(2, { score: [29, 28] }), E(1), Q(0), P(1, 33), [0, { a: 'buenas' }]); expect(s.phase).toBe('show'); expect(run(s, [1, { a: 'show', cards }])).toMatchObject({ phase: 'over', score: [29, 30] })
  })
})
describe('six players', () => {
  const end = (s: Truco) => { while (s.phase === 'play') s = move(s, s.hand!.turn, { a: 'mazo' }); return s }
  test('from 5 to 25 points, rounds and pica pica take turns; three duels of opposite seats', () => {
    const kinds = (score: number[]) => { let s = start(6, { score }); const k = [s.kind]; for (let i = 0; i < 9 && k.length < 4; i++) { s = move({ ...end(s), score }, 0, { a: 'next' }); if (s.duel === 0) k.push(s.kind) } return k }
    expect(kinds([4, 0])).toEqual(['round', 'round', 'round', 'round']); expect(kinds([5, 0])).toEqual(['pica', 'round', 'pica', 'round']); expect(kinds([24, 9])).toEqual(['pica', 'round', 'pica', 'round']); expect(kinds([25, 9])).toEqual(['round', 'round', 'round', 'round'])
    let s = start(6, { score: [5, 0] }); const pairs = [s.hand!.seats], k = s.k; for (let i = 0; i < 2; i++) { s = move(end(s), 0, { a: 'next' }); pairs.push(s.hand!.seats) }
    expect(pairs).toEqual([[1, 4], [2, 5], [3, 0]]); expect(s.k).toBe(k); expect(nextDealer(end(s))).toBe(1); expect(allowed(s, 1).size).toBe(0)
  })
  test('four players never play pica pica', () => { expect(start(4, { score: [10, 0] }).kind).toBe('round') })
})
test('bad data is refused, good data passes', () => {
  const s = start(4); expect(trucoRules.read(JSON.parse(JSON.stringify(s)))).toEqual(s)
  for (const x of [null, 1, {}, { ...s, players: ['a'] }, { ...s, score: [0] }, { ...s, hand: null }, { ...s, hand: { ...s.hand, turn: 9 } }, { ...s, phase: 'x' }]) expect(trucoRules.read(x)).toBeNull()
})

/** Whole games: everyone's phone knows only its own cards, lines are bad, and bots do whatever the rules allow. */
for (const [size, seed] of [[2, 1], [2, 2], [4, 3], [4, 4], [6, 5], [6, 6]]) test(`a whole game of ${size} (${seed}) ends equal on every phone`, () => {
  const ids = IDS.slice(0, size), random = rng(seed * 991), wire: { at: number; from: string; to: string; m: string }[] = []
  let now = 0, picas = 0, lies = 0, moves = 0
  const post = (from: string, to: string, m: unknown) => { for (let k = random() < 0.1 ? 2 : 1; k; k--) if (random() > 0.15) wire.push({ at: now + 30 + random() * 90, from, to, m: JSON.stringify(m) }) }
  const phones = ids.map(id => ({ id, cards: new Map<string, number[]>(), deck: new Map<string, number[][]>(), sync: new Synced<Truco>(noTruco, trucoRules, { others: () => ids.filter(x => x !== id), relayed: () => false, send: (to, m) => post(id, to, m) }, () => {}) }))
  phones[0].sync.set(throwKings(7, ids, random), 0)
  for (; now < 9_000_000; now += 20) {
    for (let i = wire.length - 1; i >= 0; i--) if (wire[i].at <= now) {
      const [w] = wire.splice(i, 1), p = phones.find(x => x.id === w.to)!, m = JSON.parse(w.m)
      if (m.want) { const hands = p.deck.get(m.want); if (hands) post(p.id, w.from, { key: m.want, cards: hands[p.sync.state.players.indexOf(w.from)] }) } else if (m.key) p.cards.set(m.key, m.cards); else p.sync.receive(w.from, m, now)
    }
    if (now % 200) continue
    for (const p of phones) {
      p.sync.tick(now); const s = p.sync.state; if (!s.g || s.phase === 'over') continue
      const seat = s.players.indexOf(p.id), key = dealKey(s), cards = p.cards.get(key)
      if (s.k && !cards && s.players[s.by] !== p.id) { post(p.id, s.players[s.by], { want: key }); continue }
      if (random() < 0.5) continue
      let t = s
      if (s.phase === 'kings' || s.phase === 'end') { if (nextDealer(s) === seat) { t = move(s, seat, { a: 'next' }); if (t.k !== s.k) { const hands = dealHands(size, random); p.deck.set(dealKey(t), hands); p.cards.set(dealKey(t), hands[seat]); if (t.kind === 'pica') picas++ } } }
      else if (s.phase === 'show') { if (s.hand!.envido.seat === seat) { t = move(s, seat, { a: 'show', cards: cards! }); if (t.note?.envido && !t.note.envido.honest) lies++ } }
      else {
        const can = [...allowed(s, seat)], what = can[Math.floor(random() * can.length)]; if (!what) continue
        const left = cards!.filter(c => !s.hand!.tricks.some(x => x.plays.some(y => y.card === c)))
        if (can.includes('play') && random() < 0.7) t = move(s, seat, { a: 'play', card: left[0] })
        else if (what === 'mazo' || what === 'falta') { if (random() < 0.015) t = move(s, seat, what === 'mazo' ? { a: 'mazo' } : { a: 'envido', call: 'falta' }) }
        else if (what === 'envido' || what === 'real') t = move(s, seat, { a: 'envido', call: what })
        else if (what === 'points') t = move(s, seat, { a: 'points', v: random() < 0.1 ? CLAIMS[Math.floor(random() * CLAIMS.length)] : envidoOf(cards!) })
        else if (what === 'play') t = move(s, seat, { a: 'play', card: left[0] })
        else t = move(s, seat, { a: what } as Move)
      }
      if (t !== s) { moves++; expect(trucoRules.read(JSON.parse(JSON.stringify(t)))).not.toBeNull(); p.sync.set(t, now) }
    }
    if (phones.every(p => p.sync.state.phase === 'over') && now % 5000 === 0) break
  }
  const s = phones[0].sync.state; expect(s.phase).toBe('over'); expect(Math.max(...s.score)).toBe(TARGET); expect(Math.min(...s.score)).toBeLessThan(TARGET)
  for (const p of phones) expect(p.sync.state).toEqual(s); expect(moves).toBeGreaterThan(20); if (size === 6) expect(picas).toBeGreaterThan(0); expect(lies).toBeGreaterThanOrEqual(0); expect(teamOf(3)).toBe(1)
}, 60_000)
test('a new deal can replace one whose dealer left', () => { const s = run(start(4), T(1), Q(2)), r = redeal(s, 2); expect(r).toMatchObject({ k: s.k + 1, by: 2, dealer: s.dealer, phase: 'play' }); expect(r.hand!.truco.level).toBe(0) })
