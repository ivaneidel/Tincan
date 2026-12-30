import { describe, expect, test } from 'vitest'
import { defaults, doodleRules, drawer, finish, guess, judge, newDoodle, noDoodle, pick, total, turnKey, type Doodle } from '../src/games/doodle-core'
import { CLEAR, InkIn, InkOut, PEN, Reader, UNDO } from '../src/games/ink'
import { Synced } from '../src/games/sync'
import { choices, WORDS } from '../src/games/words'

const rng = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
const word = (en: string) => WORDS.find(w => w.en === en)!

describe('Doodle words', () => {
  test('500, complete and each only once', () => {
    expect(WORDS.length).toBe(500); for (const l of [0, 1, 2]) expect(WORDS.filter(w => w.level === l).length).toBeGreaterThan(160)
    for (const lang of ['en', 'es'] as const) expect(WORDS.map(w => w[lang]).filter((w, i, all) => all.indexOf(w) !== i)).toEqual([])
    for (const w of WORDS) { expect(w.all.every(Boolean)).toBe(true); expect(judge(w.en, w)).toBe('right'); expect(judge(w.es, w)).toBe('right') }
  })
  test('three different ones of the chosen level, not played lately, and never short of them', () => {
    const random = rng(3), used: string[] = [], hard = WORDS.filter(w => w.level === 2).map(w => w.en)
    for (let i = 0; i < 150; i++) { const c = choices(2, used, random); expect(c.map(w => w.level)).toEqual([2, 2, 2]); expect(new Set(c).size).toBe(3); expect(used).not.toContain(c[0].en); used.push(c[0].en) }
    expect(choices(2, hard, random).map(w => w.en)).toEqual(hard.slice(0, 3))
  })
  test('case, accents, articles, plurals and either language are forgiven', () => {
    expect(['Bus', 'el colectivo', 'AUTOBUS', 'bondis', ' the bus! '].map(x => judge(x, word('bus')))).toEqual(Array(5).fill('right'))
    expect(['arañas', 'arana', 'una araña'].map(x => judge(x, word('spider')))).toEqual(Array(3).fill('right'))
    expect(['icecream', 'ice-cream', 'helados'].map(x => judge(x, word('ice cream')))).toEqual(Array(3).fill('right'))
    expect([judge('elefnte', word('elephant')), judge('elephants', word('elephant')), judge('lion', word('elephant')), judge('', word('elephant')), judge('?!', word('elephant'))]).toEqual(['near', 'right', 'wrong', 'wrong', 'wrong'])
    expect(judge('car', word('cat'))).toBe('wrong')
  })
})

describe('Doodle rules', () => {
  const at = (n: number, first = 0) => newDoodle(5, Array.from({ length: n }, (_, i) => String(i)), first, { turns: 2, secs: 90 })
  test('guesser and drawer score, a repeated delivery counts once, and the word is absent until the end', () => {
    let s = pick(at(3, 1), 'animal')
    expect(drawer(s)).toBe(1)
    s = guess(s, 0, 1, 'dog', word('cat')); expect(guess(s, 0, 1, 'dog', word('cat'))).toBe(s); expect(guess(s, 1, 1, 'cat', word('cat'))).toBe(s)
    expect(JSON.stringify(s)).not.toMatch(/gato|"cat"/)
    s = guess(s, 2, 1, 'el gato', word('cat'))
    expect([s.score, s.turn, s.phase, s.last]).toEqual([[0, 1, 1], 1, 'pick', { seat: 1, by: 2, word: { en: 'cat', es: 'gato' } }])
    expect(guess(s, 0, 2, 'cat', word('cat'))).toBe(s)
  })
  test('everyone draws as often as was chosen', () => {
    let s = at(4); const drew = [0, 0, 0, 0]
    while (s.phase !== 'over') { drew[drawer(s)]++; s = finish(pick(s, 'food'), -1, null) }
    expect(drew).toEqual([2, 2, 2, 2]); expect(s.turn).toBe(total(s)); expect(doodleRules.read(JSON.parse(JSON.stringify(s)))).toEqual(s)
    expect([defaults(2).turns, defaults(5).turns]).toEqual([4, 2])
  })
  test('the first version, which has no levels, agrees and does not make the others forget it', () => {
    const s = newDoodle(5, ['0', '1', '2'], 0, { turns: 2, secs: 90, level: 2 }), { level, ...old } = finish(s, -1, null)
    expect(level).toBe(2); expect(doodleRules.digest(old)).toBe(doodleRules.digest(finish(s, -1, null)))
    expect([doodleRules.merge(s, doodleRules.read(old)!), doodleRules.merge(doodleRules.read(old)!, s)]).toEqual([finish(s, -1, null), finish(s, -1, null)])
    expect(newDoodle(5, ['0', '1'], 0, { turns: 2, secs: 90 }).level).toBe(1)
  })
  test('rubbish is refused', () => {
    const s = pick(at(3), 'food')
    for (const bad of [null, 3, {}, { ...s, turn: 99 }, { ...s, phase: 'x' }, { ...s, said: [{ seat: 9 }] }, { ...s, secs: 0 }, { ...s, kind: 'zz' }, { ...s, players: ['0', '0', '1'] }]) expect(doodleRules.read(bad)).toBeNull()
  })
  test('two different moves with one number end up as one', () => {
    const s = pick(at(3), 'food'), x = finish(s, -1, null), y = guess(s, 1, 1, 'dog', word('cat'))
    expect(doodleRules.merge(x, y)).toEqual(doodleRules.merge(y, x))
  })
})

describe('Doodle ink', () => {
  test('a log read in any pieces gives the same drawing, and undo brings back a cleared sheet', () => {
    const log = [PEN, 3, 10, 10, 20, 20, PEN, 4, 5, 5, UNDO, CLEAR, UNDO, PEN, 1, 7, 8], whole = new Reader(), bits = new Reader()
    whole.read(log); for (let i = 1; i <= log.length; i++) bits.read(log, i)
    expect(bits.items).toEqual(whole.items); expect(whole.items).toEqual([{ style: 3, xy: [10, 10, 20, 20] }, { style: 1, xy: [7, 8] }])
  })
  for (const relayed of [false, true]) test(`a whole game with lost, late and repeated messages, ${relayed ? 'over relays' : 'direct'}`, () => {
    const random = rng(9), ids = ['0', '1', '2'], wire: { at: number; from: number; to: number; m: string }[] = []
    let now = 0, posts = 0, checked = 0
    const post = (from: number, to: string, m: unknown) => { posts++; for (let k = random() < 0.15 ? 2 : 1; k; k--) if (random() > 0.2) wire.push({ at: now + 60 + random() * 300, from, to: ids.indexOf(to), m: JSON.stringify(m) }); return true }
    const ends = ids.map((me, i) => {
      const sync = new Synced<Doodle>(noDoodle, doodleRules, { others: () => ids.filter(x => x !== me), relayed: () => relayed, send: (to, m) => void post(i, to, m) }, () => {})
      return { sync, log: [] as number[], key: '', out: null as InkOut | null, in: null as InkIn | null, id: 0 }
    })
    ends[0].sync.set(newDoodle(1, ids, 0, { turns: 1, secs: 60 }), 0)
    let since = 0
    while (now < 600_000 && !ends.every(e => e.sync.state.phase === 'over')) {
      now += 20
      for (const w of wire.filter(w => w.at <= now)) {
        const e = ends[w.to], m = JSON.parse(w.m), s = e.sync.state
        if (m.p === 'ink') { if (e.in?.key === m.key) e.in!.receive(m.at, m.d, now) }
        else if (m.p === 'have') { if (e.key === m.key) e.out!.rewind(ids[w.from], m.n) }
        else if (m.p === 'guess') { if (m.key === turnKey(s) && drawer(s) === w.to) { const next = guess(s, w.from, m.id, m.text, word('cat')); if (next !== s) e.sync.set(next, now) } }
        else e.sync.receive(ids[w.from], m, now)
      }
      wire.splice(0, wire.length, ...wire.filter(w => w.at > now))
      ends.forEach((e, i) => {
        const s = e.sync.state, key = turnKey(s)
        if (now % 100 === 0) e.sync.tick(now)
        if (!s.g || s.phase === 'over') return
        if (drawer(s) === i) {
          if (s.phase === 'pick') { e.key = key; e.log = []; e.out = new InkOut({ relayed: () => relayed, send: (to, m) => post(i, to, { p: 'ink', key, ...m }) }); since = now; e.sync.set(pick(s, 'animal'), now); return }
          if (now - since < 20_000 && now % 40 === 0) { if (e.log.length % 90 === 0) e.log.push(PEN, 2); e.log.push(Math.floor(random() * 1000), Math.floor(random() * 1000)) }
          e.out!.flush(e.log, e.sync.here(now), now)
        } else if (s.phase === 'draw') {
          if (e.in?.key !== key) e.in = new InkIn(key, now)
          if (e.in!.ask(now, relayed)) post(i, ids[drawer(s)], { p: 'have', key, n: e.in!.log.length })
          // Once the drawing has had time to arrive, compare it and answer.
          if (now - since > 60_000 && now % 3000 === 0) {
            const from = ends[drawer(s)]
            if (from.key === key && from.sync.state.phase === 'draw') { expect(e.in!.log).toEqual(from.log); checked++ }
            post(i, ids[drawer(s)], { p: 'guess', key, id: 1, text: 'gato' })
          }
        }
      })
    }
    for (const e of ends) expect(e.sync.state).toEqual(ends[0].sync.state)
    expect(ends[0].sync.state.phase).toBe('over'); expect(ends[0].sync.state.score.reduce((a, b) => a + b)).toBe(6); expect(checked).toBeGreaterThan(2)
    // Three phones, all on relays: posts per second from everybody together.
    if (relayed) expect(posts / (now / 1000)).toBeLessThan(2.5)
  })
})
