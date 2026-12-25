import { isOver, generalaRules, nothing, type Generala } from './generala-core'
import { prepare, step } from './generala-bot'
import { Synced, type Rules } from './sync'
import { decide } from './truco-bot'
import { dealHands, dealKey, move, nextDealer, noTruco, secureRandom, trucoRules, type Truco } from './truco-core'

/**
 * The solo opponent. It sits at the table as an ordinary second player, with its own copy of the state and only
 * the messages another phone would get. So it plays by the same rules, and in truco it never sees your cards.
 */
export const HUMAN = '0', MACHINE = '1'
export interface Seat {
  send(data: unknown): void
  load(): unknown
  save(data: unknown): void
}
export interface Machine { receive(data: unknown): void; stop(): void }

/** Calls `act` once for every new state, after a pause a person can follow. */
function player<T>(seat: Seat, start: T, rules: Rules<T>, pause: (s: T) => number, act: (s: T, set: (next: T) => void) => void) {
  const now = () => performance.now()
  let seen = '', due = 0
  const sync = new Synced<T>(start, rules, { others: () => [HUMAN], relayed: () => false, send: (_to, m) => seat.send(m) }, () => {})
  const timer = setInterval(() => {
    const n = now(), key = rules.digest(sync.state)
    sync.tick(n)
    if (key !== seen) { seen = key; due = n + pause(sync.state) }
    if (!due || n < due || !sync.present(HUMAN, n)) return
    due = 0
    act(sync.state, next => { if (next !== sync.state) sync.set(next, now()) })
  }, 60)
  sync.tick(now())
  return { sync, /** Think about the same state again. */ again: (ms: number) => { due = now() + ms }, receive: (d: unknown) => sync.receive(HUMAN, d, now()), stop: () => { clearInterval(timer); sync.leave() } }
}

export function generalaMachine(seat: Seat): Machine {
  const me = 1
  const warm = setInterval(() => { if (prepare()) clearInterval(warm) }, 16)
  const p = player<Generala>(seat, nothing, generalaRules, s => (s.roll === 0 ? 900 : s.held.some(Boolean) || s.n % 2 ? 420 : 520) + (s.roll > 0 && !s.held.some(Boolean) ? 900 : 0), (s, set) => {
    if (s.g === 0 || s.turn !== me || isOver(s)) return
    if (prepare(0)) set(step(s, secureRandom)); else p.again(150)
  })
  return { receive: p.receive, stop() { clearInterval(warm); p.stop() } }
}

const KINGS_MS = 300
export function trucoMachine(seat: Seat): Machine {
  const me = () => p.sync.state.players.indexOf(MACHINE)
  let secret = (seat.load() ?? { key: '', cards: null, deck: null }) as { key: string; cards: number[] | null; deck: number[][] | null }
  const keep = (s: typeof secret) => { secret = s; seat.save(s) }
  const pause = (s: Truco) => (s.phase === 'kings' ? s.kings.length * KINGS_MS + 1800 : s.phase === 'end' ? 4000 : s.phase === 'show' ? 300 : 800 + Math.random() * 900 + (s.hand?.said.length || s.hand?.tricks[0].plays.length ? 0 : 900))
  const p = player<Truco>(seat, noTruco, trucoRules, pause, (s, set) => {
    const at = me()
    if (at < 0 || s.phase === 'over') return
    if (s.phase === 'kings' || s.phase === 'end') {
      if (nextDealer(s) !== at) return
      const t = move(s, at, { a: 'next' }), deck = dealHands(2, secureRandom)
      keep({ key: dealKey(t), cards: deck[at], deck })
      return set(t)
    }
    if (secret.key !== dealKey(s) || !secret.cards) { seat.send({ p: 'want', key: dealKey(s) }); return p.again(400) }
    if (s.phase === 'show') { if (s.hand!.envido.seat === at) set(move(s, at, { a: 'show', cards: secret.cards })); return }
    const m = decide(s, at, secret.cards)
    if (m) set(move(s, at, m))
  })
  return {
    stop: p.stop,
    receive(data) {
      const m = data as { p?: string; key?: string; cards?: number[] }, s = p.sync.state
      if (!m?.p) return p.receive(data)
      if (m.p === 'want' && m.key === secret.key && secret.deck && me() >= 0) seat.send({ p: 'cards', key: m.key, cards: secret.deck[1 - me()] })
      if (m.p === 'cards' && m.key === dealKey(s) && m.cards) { keep({ key: m.key, cards: m.cards, deck: null }); p.again(700) }
    },
  }
}
