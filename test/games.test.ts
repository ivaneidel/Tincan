import { describe, expect, test } from 'vitest'
import { CATS, choose, emptyCard, generalaRules, hold, skip, isOver, newGame, nothing, option, points, roll, total, type Card, type Generala } from '../src/games/generala-core'
import { board, CELLS, newShapes, noShapes, scoreOf, SHAPES, shapesOver, ShapesPlayer, shapesRules, WIN, winnerOf, type Shapes } from '../src/games/shapes-core'
import { Synced, type Ending, type Rules } from '../src/games/sync'

const rng = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
const blank = emptyCard()
const NAMES = ['0', '1', '2', '3', '4', '5']

/** Synced states on N phones over lines with delay, loss and repeats, in virtual time. */
class Room<T> {
  now = 0; wire: { at: number; from: string; to: number; m: string }[] = []; ends: Synced<T>[]; posts = 0; away = new Set<number>()
  constructor(size: number, start: T, rules: Rules<T>, private net = { delay: 60, jitter: 100, loss: 0.25 }, private random = rng(5), ending?: (me: string, i: number) => Ending<T> | undefined) {
    const ids = NAMES.slice(0, size)
    this.ends = ids.map((me, i) => new Synced(start, rules, { others: () => ids.filter(x => x !== me), relayed: () => false, send: (to, m) => {
      if (this.away.has(i)) return
      this.posts++
      for (let k = this.random() < 0.2 ? 2 : 1; k > 0; k--) if (this.random() >= this.net.loss) this.wire.push({ at: this.now + this.net.delay + this.random() * this.net.jitter, from: me, to: ids.indexOf(to), m: JSON.stringify(m) })
    } }, () => {}, ending?.(me, i)))
  }
  run(ms: number, each?: () => void) {
    for (const end = this.now + ms; this.now < end;) {
      this.now += 10
      const due = this.wire.filter(w => w.at <= this.now); this.wire = this.wire.filter(w => w.at > this.now)
      for (const w of due) if (!this.away.has(w.to)) this.ends[w.to].receive(w.from, JSON.parse(w.m), this.now)
      if (this.now % 100 === 0) this.ends.forEach((e, i) => { if (!this.away.has(i)) e.tick(this.now) })
      each?.()
    }
  }
}

describe('Generala', () => {
  const p = (cat: any, dice: number[], r = 2, card: Card = blank) => points(cat, dice, r, card)
  test('scores match generala-v4, but a crossed out Generala does not open Double', () => {
    expect([p('ones', [1, 1, 2, 3, 1]), p('sixes', [6, 6, 1, 2, 3]), p('fours', [1, 2, 3, 5, 6])]).toEqual([3, 12, 0])
    expect([p('straight', [3, 1, 2, 5, 4]), p('straight', [2, 3, 4, 5, 6], 1), p('straight', [1, 3, 4, 5, 6])]).toEqual([20, 25, 0])
    expect([p('full', [2, 2, 3, 3, 3]), p('full', [2, 2, 3, 3, 3], 1), p('full', [3, 3, 3, 3, 3])]).toEqual([30, 35, 0])
    expect([p('poker', [4, 4, 4, 4, 1]), p('poker', [4, 4, 4, 4, 4], 1), p('poker', [4, 4, 4, 1, 1])]).toEqual([40, 45, 0])
    expect([p('generala', [5, 5, 5, 5, 5]), p('generala', [5, 5, 5, 5, 5], 1)]).toEqual([50, 60])
    expect([p('double', [5, 5, 5, 5, 5]), p('double', [5, 5, 5, 5, 5], 3, { ...blank, generala: 50 }), p('double', [5, 5, 5, 5, 5], 3, { ...blank, generala: 0 })]).toEqual([0, 100, 0])
  })
  test('crossing out is only allowed after the third roll, and held dice stay', () => {
    let s = roll(newGame(1, ['0', '1'], 0), () => 0)
    expect(s.dice).toEqual([1, 1, 1, 1, 1]); expect([option(s, 'twos'), option(s, 'generala')]).toEqual([null, 60])
    expect(choose(s, 'twos')).toBe(s)
    s = roll(hold(hold(s, 0), 1), () => 0.99); expect(s.dice).toEqual([1, 1, 6, 6, 6])
    s = roll(s, () => 0.5); expect(s.dice).toEqual([1, 1, 4, 4, 4]); expect(roll(s)).toBe(s); expect(option(s, 'twos')).toBe(0)
    s = choose(s, 'twos'); expect([s.turn, s.roll, s.cards[0].twos]).toEqual([1, 0, 0]); expect(s.held).not.toContain(true)
  })
  for (const size of [2, 4, 6]) test(`a whole game of ${size} stays equal on every phone over bad lines`, () => {
    const random = rng(11), t = new Room<Generala>(size, nothing, generalaRules)
    t.ends[0].set(newGame(1, NAMES.slice(0, size), 1), 0)
    t.run(900_000, () => {
      if (t.now % 300) return
      t.ends.forEach((e, i) => {
        // From minute 1, player 0 is gone and whoever notices skips them.
        if (size > 2 && t.now > 60_000) t.away.add(0)
        const s = e.state
        if (t.away.has(i) || s.g === 0 || isOver(s)) return
        if (s.turn !== i) { if (t.away.has(s.turn) && !e.present(String(s.turn), t.now)) e.set(skip(s), t.now); return }
        const cats = CATS.filter(c => option(s, c) !== null), next = s.roll === 3 || (cats.length && random() < 0.3) ? choose(s, cats[Math.floor(random() * cats.length)]) : random() < 0.4 ? hold(s, Math.floor(random() * 5)) : roll(s, random)
        if (next !== s) e.set(next, t.now)
      })
    })
    t.away.clear(); t.run(20_000)
    const states = t.ends.map(e => e.state)
    expect(isOver(states[0])).toBe(true); for (const s of states) expect(s).toEqual(states[0]); expect(total(states[0].cards[1])).toBeGreaterThan(0)
  })
  test('two different moves with one number end up as one, on every phone', () => {
    const s = roll(newGame(1, ['0', '1', '2'], 0)), x = skip(s), y = roll(s, () => 0.3)
    expect(x.n).toBe(y.n); expect(generalaRules.digest(x)).not.toBe(generalaRules.digest(y)); expect(generalaRules.merge(x, y)).toBe(generalaRules.merge(y, x))
  })
  test('a game saved by the previous version still opens', () => {
    const { players, ...old } = newGame(1, ['0', '1'], 0); expect(players.length).toBe(2); expect(generalaRules.read(old)).toEqual(newGame(1, ['0', '1'], 0))
    expect(shapesRules.read({ g: 5, log: [[1], [2]] })).toEqual({ g: 5, players: ['0', '1'], log: [[1], [2]], done: 0 })
  })
  test('garbage is not a state', () => {
    for (const x of [null, 1, {}, { ...newGame(1, ['0', '1'], 0), dice: [1, 2, 3, 4, 9] }, { ...newGame(1, ['0', '1'], 0), cards: [{}, {}] }, { ...newGame(1, ['0', '1'], 0), turn: 2 }]) expect(generalaRules.read(x)).toBeNull()
    expect(generalaRules.read(JSON.parse(JSON.stringify(newGame(1, ['0', '1'], 0))))).toEqual(newGame(1, ['0', '1'], 0))
  })
})

describe('Ending a match early', () => {
  const table = (size: number, net = { delay: 60, jitter: 100, loss: 0.25 }, old: number[] = []) => {
    const saved: number[] = Array(size).fill(0)
    const room = new Room<Generala>(size, nothing, generalaRules, net, rng(7), (me, i) => old.includes(i) ? undefined
      : { me, empty: nothing, match: s => ({ g: s.g, players: s.players, over: isOver(s) }), load: () => saved[i], save: g => { saved[i] = g } })
    room.ends[0].set(newGame(9, NAMES.slice(0, size), 0), 0); room.run(8000)
    return { room, saved, ends: room.ends }
  }
  for (const size of [2, 4, 6]) test(`${size} players: it closes for all once the last one agrees, not before`, () => {
    const { room, saved, ends } = table(size)
    ends[0].agree(room.now); room.run(8000)
    for (const e of ends) expect(e.pending()?.by).toBe('0')
    for (let i = 1; i < size - 1; i++) ends[i].agree(room.now)
    if (size > 2) { room.run(8000); for (const e of ends) { expect(e.closing).toBe(false); expect(e.missing(room.now)).toEqual([String(size - 1)]) } }
    ends[size - 1].agree(room.now); room.run(8000)
    for (const e of ends) { expect(e.closing).toBe(true); expect(e.state).toEqual(nothing); expect(e.settled(room.now)).toBe(true) }
    expect(saved).toEqual(Array(size).fill(9))
  })
  test('one refusal keeps the match for everyone, and it can be asked again', () => {
    const { room, ends } = table(3)
    ends[0].agree(room.now); room.run(5000); ends[1].agree(room.now); ends[2].refuse(room.now); room.run(8000)
    for (const e of ends) { expect(e.pending()).toBeNull(); expect(e.vote?.no).toBe('2'); expect(e.state.g).toBe(9) }
    ends[2].agree(room.now); room.run(5000)
    for (const e of ends) expect(e.pending()).toMatchObject({ n: 2, by: '2', yes: ['2'] })
  })
  test('both asking at the same moment is agreeing', () => {
    const { room, ends } = table(2)
    ends[0].agree(room.now); ends[1].agree(room.now); room.run(8000)
    for (const e of ends) expect(e.closing).toBe(true)
  })
  test('whoever leaves does not block the rest, but nobody can end it alone', () => {
    const { room, ends } = table(3)
    ends[0].agree(room.now); room.run(3000); room.away.add(1).add(2); room.run(30_000); expect(ends[0].closing).toBe(false)
    room.away.delete(1); room.run(8000); ends[1].agree(room.now); room.run(8000)
    expect([ends[0].closing, ends[1].closing]).toEqual([true, true])
    // The third one comes back with a copy of the ended match, which must not revive it nor close their screen.
    room.away.delete(2); ends[2].vote = null; room.run(8000)
    for (const e of ends) expect(e.state).toEqual(nothing)
    expect(ends[2].closing).toBe(false)
    ends[2].set(newGame(ends[2].last + 1, ['0', '1', '2'], 0), room.now); expect(ends[2].state.g).toBe(10)
  })
  test('leaving withdraws the question', () => {
    const { room, ends } = table(2, { delay: 60, jitter: 0, loss: 0 })
    ends[0].agree(room.now); room.run(1000); expect(ends[1].pending()).not.toBeNull()
    ends[0].leave(); room.away.add(0); room.run(1000); expect(ends[1].pending()).toBeNull()
  })
  test('a phone with an older version is not flooded', () => {
    const { room, ends } = table(2, { delay: 10, jitter: 0, loss: 0 }, [1]), before = room.posts
    ends[0].agree(room.now); room.run(20_000)
    expect(room.posts - before).toBeLessThan(60); expect(ends[0].closing).toBe(false); expect(ends[1].state.g).toBe(9)
  })
})

describe('Shapes', () => {
  test('boards are equal on both phones, have one right answer, and change', () => {
    for (let r = 0; r < 200; r++) {
      const b = board(1766500000000 + r * 7, r); expect(board(1766500000000 + r * 7, r)).toEqual(b)
      expect(new Set(b.cells.map(c => c.shape)).size).toBe(CELLS); expect(b.cells[b.target].shape).toBeLessThan(SHAPES.length)
    }
    expect(board(5, 0)).not.toEqual(board(5, 1)); expect(board(5, 0)).not.toEqual(board(6, 0))
  })
  /** Bots that take a fixed time from when their own screen shows the board. */
  function play(speed: number[], net: { delay: number; jitter: number; loss: number }, event?: (t: Room<Shapes>) => void) {
    const t = new Room<Shapes>(speed.length, noShapes, shapesRules, net), pl = speed.map((_, i) => new ShapesPlayer(String(i))), plan = speed.map(() => 0)
    t.ends[0].set(newShapes(77, NAMES.slice(0, speed.length)), 0)
    t.run(400_000, () => { event?.(t); speed.forEach((ms, i) => {
      if (t.away.has(i)) return
      const e = t.ends[i], me = pl[i], n = me.step(e.state, id => e.present(id, t.now), t.now)
      if (n) e.set(n, t.now)
      if (me.due(e.state, t.now)) { me.shown(t.now); plan[i] = t.now + ms }
      if (me.phase === 'live' && t.now >= plan[i]) { const r = me.tap(e.state, board(e.state.g, me.current).target, t.now); if (r && r !== 'wrong') e.set(r, t.now) }
    }) })
    for (const e of t.ends) expect(e.state).toEqual(t.ends[0].state); expect(shapesOver(t.ends[0].state)).toBe(true)
    return scoreOf(t.ends[0].state)
  }
  test('the quicker player wins every round, however bad the line', () => {
    for (const net of [{ delay: 5, jitter: 0, loss: 0 }, { delay: 60, jitter: 100, loss: 0.25 }, { delay: 900, jitter: 600, loss: 0.2 }]) {
      expect(play([400, 480], net)).toEqual([WIN, 0]); expect(play([700, 650], net)).toEqual([0, WIN])
      expect(play([700, 650, 420, 500], net)).toEqual([0, 0, WIN, 0])
    }
    expect(play([900, 800, 700, 600, 500, 510], { delay: 60, jitter: 100, loss: 0.25 })).toEqual([0, 0, 0, 0, WIN, 0])
  })
  test('the game goes on when the best player walks out, and they can come back', () => {
    const net = { delay: 60, jitter: 60, loss: 0.1 }
    const s = play([500, 300, 600], net, t => { if (t.now === 9000) t.away.add(1); if (t.now === 40_000) t.away.delete(1) })
    expect(Math.max(...s)).toBe(WIN); expect(s[0]).toBeGreaterThan(0); expect(s[1]).toBeGreaterThan(0)
  })
  test('a wrong tap costs a second', () => {
    const s = newShapes(9, ['0', '1']), me = new ShapesPlayer('0'), right = board(9, 0).target
    me.step(s, () => true, 0); expect(me.due(s, 100)).toBe(false); expect(me.due(s, 3000)).toBe(true); expect(me.tap(s, right, 3000)).toBeNull()
    me.shown(3000); expect(me.tap(s, (right + 1) % CELLS, 3100)).toBe('wrong')
    expect(me.tap(s, right, 3400)).toMatchObject({ g: 9, log: [[1400], []] })
  })
  test('ties score nothing, and missing times decide nothing', () => {
    const s: Shapes = { ...newShapes(1, ['0', '1']), log: [[300, 200, -1, 5], [300, 250, 400]] }
    expect([0, 1, 2, 3].map(i => winnerOf(s, i))).toEqual(['tie', 0, 1, null]); expect(scoreOf(s)).toEqual([1, 1])
  })
  test('after a reload the others give your times back', () => {
    const at = (log: number[][], done = 0): Shapes => ({ ...newShapes(4, ['0', '1']), log, done })
    expect(shapesRules.merge(noShapes, at([[1, 2], [3]]))).toEqual(at([[1, 2], [3]]))
    expect(shapesRules.merge(at([[1], [3, 4]]), at([[1, 2], [3]], 1))).toEqual(at([[1, 2], [3, 4]], 1))
  })
})

test('an idle table stays quiet, and leaving is noticed', () => {
  const t = new Room<Shapes>(2, newShapes(1, ['0', '1']), shapesRules, { delay: 20, jitter: 0, loss: 0 })
  t.run(3000); const before = t.posts; t.run(40_000); expect(t.posts - before).toBeLessThanOrEqual(22)
  expect(t.ends[0].present('1', t.now)).toBe(true); t.ends[1].leave(); t.run(100); expect(t.ends[0].present('1', t.now)).toBe(false)
})
