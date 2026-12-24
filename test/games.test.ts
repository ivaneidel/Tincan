import { describe, expect, test } from 'vitest'
import { CATS, choose, generalaRules, hold, isOver, newGame, nothing, option, points, roll, total, type Card, type Generala } from '../src/games/generala-core'
import { board, CELLS, noShapes, scoreOf, SHAPES, shapesOver, ShapesPlayer, shapesRules, WIN, winnerOf, type Shapes } from '../src/games/shapes-core'
import { Synced, type Rules } from '../src/games/sync'

const rng = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
const blank = nothing.cards[0]

/** Two synced states over a line with delay, loss and repeats, in virtual time. */
class Pair<T> {
  now = 0; wire: { at: number; to: number; m: string }[] = []; ends: [Synced<T>, Synced<T>]; posts = 0
  constructor(start: T, rules: Rules<T>, private net = { delay: 60, jitter: 100, loss: 0.25 }, private random = rng(5)) {
    this.ends = [0, 1].map(i => new Synced(start, rules, m => {
      this.posts++
      for (let k = this.random() < 0.2 ? 2 : 1; k > 0; k--) if (this.random() >= this.net.loss) this.wire.push({ at: this.now + this.net.delay + this.random() * this.net.jitter, to: 1 - i, m: JSON.stringify(m) })
    }, () => {})) as any
  }
  run(ms: number, each?: () => void) {
    for (const end = this.now + ms; this.now < end;) {
      this.now += 10
      const due = this.wire.filter(w => w.at <= this.now); this.wire = this.wire.filter(w => w.at > this.now)
      for (const w of due) this.ends[w.to].receive(JSON.parse(w.m), this.now)
      if (this.now % 100 === 0) this.ends.forEach(e => e.tick(this.now))
      each?.()
    }
  }
}

describe('Generala', () => {
  const p = (cat: any, dice: number[], r = 2, card: Card = blank) => points(cat, dice, r, card)
  test('scores match generala-v4', () => {
    expect([p('ones', [1, 1, 2, 3, 1]), p('sixes', [6, 6, 1, 2, 3]), p('fours', [1, 2, 3, 5, 6])]).toEqual([3, 12, 0])
    expect([p('straight', [3, 1, 2, 5, 4]), p('straight', [2, 3, 4, 5, 6], 1), p('straight', [1, 3, 4, 5, 6])]).toEqual([20, 25, 0])
    expect([p('full', [2, 2, 3, 3, 3]), p('full', [2, 2, 3, 3, 3], 1), p('full', [3, 3, 3, 3, 3])]).toEqual([30, 35, 0])
    expect([p('poker', [4, 4, 4, 4, 1]), p('poker', [4, 4, 4, 4, 4], 1), p('poker', [4, 4, 4, 1, 1])]).toEqual([40, 45, 0])
    expect([p('generala', [5, 5, 5, 5, 5]), p('generala', [5, 5, 5, 5, 5], 1)]).toEqual([50, 60])
    expect([p('double', [5, 5, 5, 5, 5]), p('double', [5, 5, 5, 5, 5], 3, { ...blank, generala: 50 })]).toEqual([0, 100])
  })
  test('crossing out is only allowed after the third roll, and held dice stay', () => {
    let s = roll(newGame(1, 0), () => 0)
    expect(s.dice).toEqual([1, 1, 1, 1, 1]); expect([option(s, 'twos'), option(s, 'generala')]).toEqual([null, 60])
    expect(choose(s, 'twos')).toBe(s)
    s = roll(hold(hold(s, 0), 1), () => 0.99); expect(s.dice).toEqual([1, 1, 6, 6, 6])
    s = roll(s, () => 0.5); expect(s.dice).toEqual([1, 1, 4, 4, 4]); expect(roll(s)).toBe(s); expect(option(s, 'twos')).toBe(0)
    s = choose(s, 'twos'); expect([s.turn, s.roll, s.cards[0].twos]).toEqual([1, 0, 0]); expect(s.held).not.toContain(true)
  })
  test('a whole game stays equal on both phones over a bad line', () => {
    const random = rng(11), t = new Pair<Generala>(nothing, generalaRules)
    t.ends[0].set(newGame(1, 1), 0)
    let moves = 0
    t.run(400_000, () => {
      if (t.now % 300) return
      for (const i of [0, 1] as const) {
        const e = t.ends[i], s = e.state
        if (s.g === 0 || s.turn !== i || isOver(s)) continue
        const cats = CATS.filter(c => option(s, c) !== null), next = s.roll === 3 || (cats.length && random() < 0.3) ? choose(s, cats[Math.floor(random() * cats.length)]) : random() < 0.4 ? hold(s, Math.floor(random() * 5)) : roll(s, random)
        if (next !== s) { e.set(next, t.now); moves++ }
      }
    })
    const [a, b] = t.ends.map(e => e.state)
    expect(isOver(a)).toBe(true); expect(a).toEqual(b); expect(moves).toBeGreaterThan(44); expect(total(a.cards[0])).toBeGreaterThan(0)
  })
  test('garbage is not a state', () => {
    for (const x of [null, 1, {}, { ...newGame(1, 0), dice: [1, 2, 3, 4, 9] }, { ...newGame(1, 0), cards: [{}, {}] }, { ...newGame(1, 0), turn: 2 }]) expect(generalaRules.read(x)).toBeNull()
    expect(generalaRules.read(JSON.parse(JSON.stringify(newGame(1, 0))))).toEqual(newGame(1, 0))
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
  function play(speed: [number, number], net: { delay: number; jitter: number; loss: number }) {
    const t = new Pair<Shapes>(noShapes, shapesRules, net), pl = [new ShapesPlayer(0), new ShapesPlayer(1)], plan = [0, 0]
    t.ends[0].set({ g: 77, log: [[], []] }, 0)
    t.run(300_000, () => { for (const i of [0, 1]) {
      const e = t.ends[i], me = pl[i], n = me.step(e.state, e.present(t.now), t.now)
      if (n) e.set(n, t.now)
      if (me.due(e.state, t.now)) { me.shown(t.now); plan[i] = t.now + speed[i] }
      if (me.phase === 'live' && t.now >= plan[i]) { const r = me.tap(e.state, board(e.state.g, me.current).target, t.now); if (r && r !== 'wrong') e.set(r, t.now) }
    } })
    expect(t.ends[0].state).toEqual(t.ends[1].state); expect(shapesOver(t.ends[0].state)).toBe(true)
    return scoreOf(t.ends[0].state)
  }
  test('the quicker player wins every round, however bad the line', () => {
    for (const net of [{ delay: 5, jitter: 0, loss: 0 }, { delay: 60, jitter: 100, loss: 0.25 }, { delay: 900, jitter: 600, loss: 0.2 }]) {
      expect(play([400, 480], net)).toEqual([WIN, 0]); expect(play([700, 650], net)).toEqual([0, WIN])
    }
  })
  test('a wrong tap costs a second', () => {
    const s: Shapes = { g: 9, log: [[], []] }, me = new ShapesPlayer(0), right = board(9, 0).target
    me.step(s, true, 0); expect(me.due(s, 100)).toBe(false); expect(me.due(s, 3000)).toBe(true); expect(me.tap(s, right, 3000)).toBeNull()
    me.shown(3000); expect(me.tap(s, (right + 1) % CELLS, 3100)).toBe('wrong')
    expect(me.tap(s, right, 3400)).toEqual({ g: 9, log: [[1400], []] })
  })
  test('ties score nothing, and missing times decide nothing', () => {
    const s: Shapes = { g: 1, log: [[300, 200, -1, 5], [300, 250, 400]] }
    expect([0, 1, 2, 3].map(i => winnerOf(s, i))).toEqual(['tie', 0, 1, null]); expect(scoreOf(s)).toEqual([1, 1])
  })
  test('after a reload the other phone gives your times back', () => {
    expect(shapesRules.merge(noShapes, { g: 4, log: [[1, 2], [3]] })).toEqual({ g: 4, log: [[1, 2], [3]] })
    expect(shapesRules.merge({ g: 4, log: [[1], [3, 4]] }, { g: 4, log: [[1, 2], [3]] })).toEqual({ g: 4, log: [[1, 2], [3, 4]] })
  })
})

test('an idle pair stays quiet, and leaving is noticed', () => {
  const t = new Pair<Shapes>({ g: 1, log: [[], []] }, shapesRules, { delay: 20, jitter: 0, loss: 0 })
  t.run(3000); const before = t.posts; t.run(40_000); expect(t.posts - before).toBeLessThanOrEqual(22)
  expect(t.ends[0].present(t.now)).toBe(true); t.ends[1].leave(); t.run(100); expect(t.ends[0].present(t.now)).toBe(false)
})
