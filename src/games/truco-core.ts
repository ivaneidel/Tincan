import { readPlayers, type Rules } from './sync'

/** Argentine truco without flor, for 2, 4 or 6 players, to 30. Nothing here ever holds a card nobody has shown. */

// ── Cards: suit * 10 + position in NUMBERS ─────────────────
export const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12]
export const SUITS = ['espada', 'basto', 'oro', 'copa'] as const
export const suitOf = (c: number) => Math.floor(c / 10)
export const numberOf = (c: number) => NUMBERS[c % 10]
export const cardOf = (number: number, suit: (typeof SUITS)[number]) => SUITS.indexOf(suit) * 10 + NUMBERS.indexOf(number)
const KING = 12

export function strength(c: number): number {
  const n = numberOf(c), s = SUITS[suitOf(c)]
  if (n === 1) return s === 'espada' ? 14 : s === 'basto' ? 13 : 8
  if (n === 7) return s === 'espada' ? 12 : s === 'oro' ? 11 : 4
  return { 3: 10, 2: 9, 12: 7, 11: 6, 10: 5, 6: 3, 5: 2, 4: 1 }[n]!
}
export function envidoOf(cards: number[]): number {
  const worth = (c: number) => (numberOf(c) >= 10 ? 0 : numberOf(c))
  let best = Math.max(...cards.map(worth))
  for (const a of cards) for (const b of cards) if (a < b && suitOf(a) === suitOf(b)) best = Math.max(best, 20 + worth(a) + worth(b))
  return best
}
export const CLAIMS = [0, 1, 2, 3, 4, 5, 6, 7, ...Array.from({ length: 14 }, (_, i) => 20 + i)]

/** Dice and cards deserve better than Math.random. */
export const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
export function shuffled(random: () => number): number[] {
  const deck = Array.from({ length: 40 }, (_, i) => i)
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
  return deck
}
export const dealHands = (seats: number, random: () => number) => { const d = shuffled(random); return Array.from({ length: seats }, (_, i) => d.slice(i * 3, i * 3 + 3)) }

// ── Signs between partners ─────────────────────────────────
export const SIGNS = ['brows', 'wink', 'right', 'left', 'bite', 'kiss', 'open', 'nose', 'blind'] as const
export type Sign = (typeof SIGNS)[number]
const GOOD_ENVIDO = 27
/** The traditional ones for the cards still in hand. `envido`: whether it can still be called. */
export function signsFor(hand: number[], left: number[], envido: boolean): Sign[] {
  const of: Record<number, Sign> = { 14: 'brows', 13: 'wink', 12: 'right', 11: 'left', 10: 'bite', 9: 'kiss', 8: 'open' }
  const signs = [...left].sort((a, b) => strength(b) - strength(a)).flatMap(c => of[strength(c)] ?? [])
  if (envido && envidoOf(hand) >= GOOD_ENVIDO) signs.push('nose')
  return signs.length ? signs : ['blind']
}

// ── State ──────────────────────────────────────────────────
export type Call = 'envido' | 'real' | 'falta'
export type Said = { seat: number; what: Call | 'truco' | 'retruco' | 'vale4' | 'quiero' | 'no' | 'buenas' | 'mazo' | 'points'; v?: number }

export interface Hand {
  /** Who plays this one: everybody, or the two of a duel in pica pica. The first is the mano. */
  seats: number[]
  turn: number
  lead: number
  tricks: { plays: { seat: number; card: number }[]; winner: number | null }[]
  folded: number[]
  /** level: what has been accepted, 0 to 3. asked: what awaits an answer. owner: the only team that may raise. */
  truco: { level: number; asked: number; from: number; owner: number }
  /** open: awaits an answer. won: team, once decided. claims: -1 stands for "son buenas". */
  envido: { calls: Call[]; from: number; open: boolean; agreed: boolean; claims: { seat: number; v: number }[]; won: number; seat: number; paid: boolean }
  said: Said[]
  result: { team: number; points: number } | null
}
export interface Note { envido: { team: number; points: number; seat: number; v: number; honest: boolean } | null; truco: { team: number; points: number } | null; cards: number[] }

export interface Truco {
  g: number
  n: number
  /** By seat, in playing order. Even seats play against odd ones. */
  players: string[]
  phase: 'kings' | 'play' | 'show' | 'end' | 'over'
  kings: { seat: number; card: number }[]
  score: number[]
  /** Deal number, whose deal it is, and whose phone really dealt. */
  k: number
  dealer: number
  by: number
  kind: 'round' | 'pica'
  duel: number
  hand: Hand | null
  note: Note | null
}
export const TARGET = 30, GOOD = 15, PICA_FROM = 5, PICA_UNTIL = 25
export const noTruco: Truco = { g: 0, n: 0, players: [], phase: 'kings', kings: [], score: [0, 0], k: 0, dealer: 0, by: 0, kind: 'round', duel: 0, hand: null, note: null }
export const teamOf = (seat: number) => seat % 2
/** Identifies a deal, also when two phones dealt at the same moment. */
export const dealKey = (s: Truco) => `${s.g}.${s.k}.${s.by}`

/** Cards go round face up; the first half to get a king play together, and the first king deals first. */
export function throwKings(g: number, ids: string[], random: () => number): Truco {
  const need = ids.length / 2, draws: { id: string; card: number }[] = [], kings: string[] = []
  let at = 0
  for (const card of shuffled(random)) {
    while (kings.includes(ids[at % ids.length])) at++
    const id = ids[at++ % ids.length]
    draws.push({ id, card })
    if (numberOf(card) === KING && kings.push(id) === need) break
  }
  const rest = ids.filter(p => !kings.includes(p)), players = kings.flatMap((p, i) => [p, rest[i]])
  return { ...noTruco, g, players, kings: draws.map(d => ({ seat: players.indexOf(d.id), card: d.card })) }
}

function freshHand(seats: number[]): Hand {
  return {
    seats, turn: seats[0], lead: seats[0], tricks: [{ plays: [], winner: null }], folded: [], said: [], result: null,
    truco: { level: 0, asked: 0, from: -1, owner: -1 },
    envido: { calls: [], from: -1, open: false, agreed: false, claims: [], won: -1, seat: -1, paid: false },
  }
}

// ── Questions about a state ────────────────────────────────
const other = (team: number) => 1 - team
const WORTH: Record<Call, number> = { envido: 2, real: 3, falta: 0 }
const TRUCO = ['truco', 'retruco', 'vale4'] as const
export const nextTruco = (h: Hand) => TRUCO[h.truco.asked || h.truco.level]

export function envidoPoints(s: Truco, team: number): number {
  const calls = s.hand!.envido.calls
  if (!calls.includes('falta')) return calls.reduce((sum, c) => sum + WORTH[c], 0)
  // In malas it is the whole game; later, what the leaders still need.
  return TARGET - (Math.max(...s.score) < GOOD ? s.score[team] : Math.max(...s.score))
}
const refusedEnvido = (calls: Call[]) => Math.max(1, calls.slice(0, -1).reduce((sum, c) => sum + WORTH[c], 0))
const playing = (h: Hand, seat: number) => h.seats.includes(seat) && !h.folded.includes(seat)
const hasPlayed = (h: Hand, seat: number) => h.tricks.some(t => t.plays.some(p => p.seat === seat))

/** Seats that are not from the team holding the best claim speak in order from the mano. */
export function speaker(h: Hand): number | null {
  const e = h.envido
  if (!e.agreed || e.won >= 0) return null
  const best = bestClaim(h)
  return h.seats.find(s => playing(h, s) && !e.claims.some(c => c.seat === s) && (!best || teamOf(best.seat) !== teamOf(s))) ?? null
}
export function bestClaim(h: Hand) {
  // On a tie, whoever is closer to the mano wins.
  return h.envido.claims.filter(c => c.v >= 0).sort((a, b) => b.v - a.v || h.seats.indexOf(a.seat) - h.seats.indexOf(b.seat))[0] ?? null
}
/** The team that owes an answer, if any. */
export function answering(h: Hand): number | null {
  if (h.envido.open) return other(h.envido.from)
  if (h.envido.agreed && h.envido.won < 0) return null
  return h.truco.asked ? other(h.truco.from) : null
}

export type Move =
  | { a: 'play'; card: number } | { a: 'truco' } | { a: 'envido'; call: Call } | { a: 'quiero' } | { a: 'no' }
  | { a: 'points'; v: number } | { a: 'buenas' } | { a: 'mazo' } | { a: 'show'; cards: number[] } | { a: 'next' }

/** What the rules allow, never what the cards suggest. */
export function allowed(s: Truco, seat: number): Set<Move['a'] | Call> {
  const can = new Set<Move['a'] | Call>(), h = s.hand
  if (seat < 0 || !h || s.phase !== 'play' || !playing(h, seat)) return can
  const mine = teamOf(seat), e = h.envido, owes = answering(h), speaks = speaker(h)
  if (speaks !== null) {
    if (speaks === seat) { can.add('points'); if (bestClaim(h)) can.add('buenas') }
    return can
  }
  const opening = !e.calls.length && h.tricks.length === 1 && !hasPlayed(h, seat) && h.truco.level === 0
  if (owes === null) {
    if (h.turn === seat) { can.add('play'); can.add('mazo') }
    if (h.truco.level < 3 && (h.truco.owner === -1 || h.truco.owner === mine)) can.add('truco')
    if (opening) for (const c of ['envido', 'real', 'falta'] as const) can.add(c)
    return can
  }
  if (owes !== mine) return can
  can.add('quiero'); can.add('no')
  if (e.open) {
    if (!e.calls.includes('real') && !e.calls.includes('falta')) { if (e.calls.length < 2) can.add('envido'); can.add('real') }
    if (!e.calls.includes('falta')) can.add('falta')
  } else {
    if (h.truco.asked < 3) can.add('truco')
    // "El envido está primero."
    if (opening && h.truco.asked === 1) for (const c of ['envido', 'real', 'falta'] as const) can.add(c)
  }
  return can
}

/** Who deals next, or for the next duel, who moves things along. */
export const nextDealer = (s: Truco) => (s.phase === 'kings' || (s.kind === 'pica' && s.duel < 2) ? s.dealer : (s.dealer + 1) % s.players.length)
export const nextIsDuel = (s: Truco) => s.phase === 'end' && s.kind === 'pica' && s.duel < 2

// ── Moves ──────────────────────────────────────────────────
const turnAfter = (h: Hand, seat: number): number => {
  const at = h.seats.indexOf(seat)
  for (let i = 1; i <= h.seats.length; i++) { const next = h.seats[(at + i) % h.seats.length]; if (playing(h, next)) return next }
  return seat
}

/** Returns the same object when the move is not allowed. */
export function move(s: Truco, seat: number, m: Move): Truco {
  if (m.a === 'next') return next(s, seat)
  if (m.a === 'show') return show(s, seat, m.cards)
  const can = allowed(s, seat)
  if (!can.has(m.a === 'envido' ? m.call : m.a)) return s
  const h: Hand = structuredClone(s.hand!), mine = teamOf(seat), say = (what: Said['what'], v?: number) => { h.said.push(v === undefined ? { seat, what } : { seat, what, v }) }
  const done = (state: Partial<Truco> = {}): Truco => ({ ...s, ...state, n: s.n + 1, hand: h })
  switch (m.a) {
    case 'play': {
      if (h.tricks.some(t => t.plays.some(p => p.card === m.card))) return s
      h.tricks.at(-1)!.plays.push({ seat, card: m.card })
      return advance(done(), seat)
    }
    case 'mazo':
      say('mazo')
      h.folded.push(seat)
      return h.seats.some(x => teamOf(x) === mine && playing(h, x)) ? advance(done(), seat) : finish(done(), other(mine), h.truco.level + 1)
    case 'truco': {
      if (h.truco.asked) { h.truco.level = h.truco.asked; say('quiero') }
      say(TRUCO[h.truco.level])
      h.truco = { level: h.truco.level, asked: h.truco.level + 1, from: mine, owner: -1 }
      return done()
    }
    case 'envido':
      say(m.call)
      h.envido = { ...h.envido, calls: [...h.envido.calls, m.call], from: mine, open: true }
      return done()
    case 'quiero':
      say('quiero')
      if (h.envido.open) h.envido = { ...h.envido, open: false, agreed: true }
      else h.truco = { level: h.truco.asked, asked: 0, from: -1, owner: mine }
      return done()
    case 'no': {
      say('no')
      if (!h.envido.open) return finish(done(), other(mine), h.truco.asked)
      const team = h.envido.from, points = refusedEnvido(h.envido.calls), score = s.score.map((v, i) => (i === team ? Math.min(TARGET, v + points) : v))
      h.envido = { ...h.envido, open: false, won: team, paid: true }
      return score[team] >= TARGET ? done({ score, phase: 'over', note: { envido: { team, points, seat: -1, v: -1, honest: true }, truco: null, cards: [] } }) : done({ score })
    }
    case 'points':
    case 'buenas': {
      const v = m.a === 'points' ? m.v : -1
      if (m.a === 'points' && !CLAIMS.includes(m.v)) return s
      if (v < 0) say('buenas'); else say('points', v)
      h.envido.claims.push({ seat, v })
      if (speaker(h) !== null) return done()
      const best = bestClaim(h)!
      h.envido.won = teamOf(best.seat); h.envido.seat = best.seat
      // Envido counts before truco, so it can end the game here, once the cards are seen.
      return s.score[h.envido.won] + envidoPoints({ ...s, hand: h }, h.envido.won) >= TARGET ? done({ phase: 'show' }) : done()
    }
  }
}

function advance(s: Truco, from: number): Truco {
  const h = s.hand!, trick = h.tricks.at(-1)!
  if (h.seats.some(x => playing(h, x) && !trick.plays.some(p => p.seat === x))) { h.turn = turnAfter(h, from); return s }
  const top = Math.max(...trick.plays.map(p => strength(p.card))), best = trick.plays.filter(p => strength(p.card) === top)
  const tied = best.some(p => teamOf(p.seat) !== teamOf(best[0].seat))
  trick.winner = tied ? -1 : best[0].seat
  const winner = handWinner(h)
  if (winner !== null) return finish(s, winner, h.truco.level + 1)
  if (!tied) h.lead = best[0].seat
  h.turn = playing(h, h.lead) ? h.lead : turnAfter(h, h.lead)
  h.tricks.push({ plays: [], winner: null })
  return s
}

/** Best of three; after a tie the earlier decided trick counts, and three ties go to the mano. */
export function handWinner(h: Hand): number | null {
  const [a, b, c] = h.tricks.map(t => (t.winner === null ? null : t.winner < 0 ? 'tie' : teamOf(t.winner)))
  if (a === undefined || a === null || b === undefined || b === null) return null
  if (a === 'tie' && b !== 'tie') return b
  if (a !== 'tie' && (b === 'tie' || b === a)) return a
  if (c === undefined || c === null) return null
  if (c !== 'tie') return c
  return a !== 'tie' ? a : teamOf(h.seats[0])
}

function finish(s: Truco, team: number, points: number): Truco {
  s.hand!.result = { team, points }
  const e = s.hand!.envido
  return e.won >= 0 && !e.paid ? { ...s, phase: 'show' } : settle(s, true, [])
}

/** The winner of the envido lays down the hand. `honest: null` lets it pass unseen, for someone who left. */
function show(s: Truco, seat: number, cards: number[]): Truco {
  const h = s.hand
  if (s.phase !== 'show' || !h) return s
  const claimer = h.envido.seat, v = bestClaim(h)!.v
  if (!cards.length) return settle({ ...s, n: s.n + 1 }, true, [])
  const played = h.tricks.flatMap(t => t.plays)
  const real = seat === claimer && new Set(cards).size === 3 && cards.every(c => Number.isInteger(c) && c >= 0 && c < 40)
    && played.every(p => (p.seat === claimer) === cards.includes(p.card))
  return real ? settle({ ...s, n: s.n + 1 }, envidoOf(cards) === v, cards) : s
}

function settle(s: Truco, honest: boolean, cards: number[]): Truco {
  const h = s.hand!, e = h.envido, score = [...s.score], note: Note = { envido: null, truco: null, cards }
  if (e.won >= 0 && !e.paid) {
    const team = honest ? e.won : other(e.won), points = Math.min(envidoPoints(s, team), TARGET - score[team])
    score[team] += points
    note.envido = { team, points, seat: e.seat, v: bestClaim(h)!.v, honest }
  }
  if (h.result && Math.max(...score) < TARGET) {
    const { team, points } = h.result
    note.truco = { team, points }
    score[team] = Math.min(TARGET, score[team] + points)
  }
  return { ...s, score, note, phase: Math.max(...score) >= TARGET ? 'over' : 'end' }
}

/** Deals the next hand, or starts the next duel with the cards already dealt. */
function next(s: Truco, seat: number): Truco {
  if ((s.phase !== 'kings' && s.phase !== 'end') || seat < 0) return s
  const N = s.players.length
  const duelists = (dealer: number, duel: number) => [(dealer + 1 + duel) % N, (dealer + 1 + duel + 3) % N]
  if (nextIsDuel(s)) return { ...s, n: s.n + 1, phase: 'play', duel: s.duel + 1, note: null, hand: freshHand(duelists(s.dealer, s.duel + 1)) }
  const dealer = nextDealer(s), top = Math.max(...s.score)
  const pica = N === 6 && top >= PICA_FROM && top < PICA_UNTIL && s.kind !== 'pica'
  return {
    ...s, n: s.n + 1, k: s.k + 1, dealer, by: seat, phase: 'play', kind: pica ? 'pica' : 'round', duel: 0, note: null,
    hand: freshHand(pica ? duelists(dealer, 0) : Array.from({ length: N }, (_, i) => (dealer + 1 + i) % N)),
  }
}
/** Same deal again, for when the phone that dealt is gone and someone never got their cards. */
export function redeal(s: Truco, seat: number): Truco {
  if (s.phase !== 'play' || seat < 0 || !s.hand) return s
  return { ...s, n: s.n + 1, k: s.k + 1, by: seat, hand: freshHand(s.hand.seats) }
}

// ── Agreement between phones ───────────────────────────────
const content = (s: Truco) => JSON.stringify([s.players, s.phase, s.kings, s.score, s.k, s.dealer, s.by, s.kind, s.duel, s.hand, s.note])
function hash(text: string) { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36) }
const int = (v: unknown, lo: number, hi: number) => Number.isSafeInteger(v) && (v as number) >= lo && (v as number) <= hi

export const trucoRules: Rules<Truco> = {
  // Two people of a team may answer at the same moment. Any fixed rule will do, as long as all phones share it.
  merge: (a, b) => (a.g !== b.g ? (b.g > a.g ? b : a) : a.n !== b.n ? (b.n > a.n ? b : a) : content(b) > content(a) ? b : a),
  digest: s => `${s.g}.${s.n}.${hash(content(s))}`,
  read(raw) {
    const s = raw as Truco
    if (s?.g === 0) return noTruco
    try {
      const N = s.players.length, seat = (v: unknown) => int(v, 0, N - 1), card = (v: unknown) => int(v, 0, 39), h = s.hand
      const ok = readPlayers(s.players, N) && [2, 4, 6].includes(N) && int(s.g, 1, Number.MAX_SAFE_INTEGER) && int(s.n, 0, 1e6) && int(s.k, 0, 1e5) && seat(s.dealer) && seat(s.by)
        && ['kings', 'play', 'show', 'end', 'over'].includes(s.phase) && ['round', 'pica'].includes(s.kind) && int(s.duel, 0, 2)
        && s.score.length === 2 && s.score.every(v => int(v, 0, TARGET)) && s.kings.length <= 40 && s.kings.every(x => seat(x.seat) && card(x.card))
        && (h ? h.seats.length >= 2 && h.seats.every(seat) && seat(h.turn) && seat(h.lead) && h.folded.every(seat) && h.tricks.length >= 1 && h.tricks.length <= 3
          && h.tricks.every(t => (t.winner === null || int(t.winner, -1, N - 1)) && t.plays.every(p => seat(p.seat) && card(p.card)))
          && int(h.truco.level, 0, 3) && int(h.truco.asked, 0, 3) && int(h.truco.from, -1, 1) && int(h.truco.owner, -1, 1)
          && h.envido.calls.length <= 4 && h.envido.calls.every(c => c in WORTH) && int(h.envido.from, -1, 1) && int(h.envido.won, -1, 1) && int(h.envido.seat, -1, N - 1)
          && h.envido.claims.every(c => seat(c.seat) && int(c.v, -1, 33)) && h.said.length < 100 && h.said.every(x => seat(x.seat) && typeof x.what === 'string')
          : s.phase === 'kings')
        && (!s.note || (s.note.cards.length <= 3 && s.note.cards.every(card)))
      return ok ? s : null
    } catch { return null }
  },
}
