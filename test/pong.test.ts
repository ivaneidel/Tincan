import { expect, test } from 'vitest'
import { ballAt, clampPaddle, PongCore, WIN, type Flight, type Packet } from '../src/games/pong-core'

function rng(s: number) { return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 } }

/** Two phones with unrelated clocks and a bad line between them, stepped in virtual time. */
class Table {
  now = 0
  clocks = [5_000, 918_273]
  phones: [PongCore, PongCore]
  wire: { at: number; to: 0 | 1; p: string }[] = []
  asleep = [false, false]
  cut = false
  seen = new Map<number, string>()
  hits = 0
  constructor(private net: { delay: [number, number]; jitter: number; loss: number }, private skill: [number, number], private random = rng(3)) {
    this.phones = [new PongCore(0, 'a', rng(1)), new PongCore(1, 'b', rng(2))]
  }
  time(i: 0 | 1) { return this.now + this.clocks[i] }
  run(ms: number, each?: () => void) {
    for (const end = this.now + ms; this.now < end;) {
      this.now += 4
      for (const m of this.wire.filter(m => m.at <= this.now)) this.phones[m.to].receive(JSON.parse(m.p), this.time(m.to))
      this.wire = this.wire.filter(m => m.at > this.now)
      if (this.now % 16 === 0) for (const i of [0, 1] as const) {
        if (this.asleep[i]) continue
        const me = this.phones[i], t = this.time(i)
        if (me.flight) me.paddle = clampPaddle(me.paddle + (ballAt(me.flight, me.shared(t)).x - me.paddle) * this.skill[i])
        if (me.step(t) === 'hit') this.hits++
        const p: Packet = me.packet(t)
        if (!this.cut && this.random() >= this.net.loss) this.wire.push({ at: this.now + this.net.delay[i] + this.random() * this.net.jitter, to: i ? 0 : 1, p: JSON.stringify(p) })
      }
      // The heart of it: one flight number can only ever mean one thing, on both phones.
      for (const { flight } of this.phones) if (flight) {
        const text = JSON.stringify(Object.entries(flight).sort())
        expect(this.seen.get(flight.n) ?? text).toBe(text)
        this.seen.set(flight.n, text)
      }
      each?.()
    }
  }
}

for (const [name, net] of Object.entries({
  'a perfect line': { delay: [0, 0], jitter: 0, loss: 0 },
  '4G: 40 ms, jitter, 5% loss': { delay: [35, 45], jitter: 30, loss: 0.05 },
  'awful: 150 ms, heavy jitter, 30% loss': { delay: [150, 150], jitter: 120, loss: 0.3 },
} as Record<string, { delay: [number, number]; jitter: number; loss: number }>)) {
  test(`both phones always agree on ${name}`, () => {
    const t = new Table(net, [0.5, 0.035])
    t.run(240_000)
    expect(t.hits).toBeGreaterThan(20)
    const [a, b] = t.phones.map(p => p.flight!)
    expect(a.over).toBe(true); expect(a).toEqual(b); expect(Math.max(...a.score)).toBe(WIN)
  })
}
test('it measures the round trip, loss, and the other clock', () => {
  const t = new Table({ delay: [40, 40], jitter: 0, loss: 0.1 }, [0.5, 0.5]); t.run(8000)
  for (const i of [0, 1] as const) {
    const s = t.phones[i].stats(t.time(i))
    expect(s.rtt).toBeGreaterThanOrEqual(80); expect(s.rtt).toBeLessThan(90)
    expect(s.loss).toBeGreaterThan(0.04); expect(s.loss).toBeLessThan(0.18)
  }
  expect(Math.abs(t.phones[1].shared(t.time(1)) - t.phones[0].shared(t.time(0)))).toBeLessThan(5)
})
test('a dropped line or a sleeping phone costs nobody a point', () => {
  const t = new Table({ delay: [30, 30], jitter: 10, loss: 0 }, [0.6, 0.6]); t.run(6000)
  const before = [...t.phones[0].flight!.score]
  t.cut = true; t.run(5000); t.cut = false; t.run(1200)
  t.asleep[1] = true; t.run(5000); t.asleep[1] = false; t.run(1200)
  t.asleep[0] = true; t.run(5000); t.asleep[0] = false; t.run(1200)
  expect(t.phones[0].flight!.score).toEqual(before)
  const n = t.phones[0].flight!.n; t.run(8000); expect(t.phones[0].flight!.n).toBeGreaterThan(n)
})
test('leaving and coming back keeps the score, whichever side left', () => {
  for (const who of [0, 1] as const) {
    const t = new Table({ delay: [30, 30], jitter: 5, loss: 0 }, [0.02, 0.02]); t.run(9000)
    const total = (f: Flight | null) => f!.score[0] + f!.score[1], had = total(t.phones[who ? 0 : 1].flight)
    expect(had).toBeGreaterThan(0)
    t.phones[who] = new PongCore(who, 'new', rng(9)); t.wire = []; t.run(1000)
    expect(total(t.phones[who].flight)).toBeGreaterThanOrEqual(had)
    expect(t.phones[0].flight).toEqual(t.phones[1].flight)
  }
})
test('either player can ask for a rematch', () => {
  for (const who of [0, 1] as const) {
    const t = new Table({ delay: [30, 30], jitter: 5, loss: 0.1 }, [0.5, 0.01])
    while (!t.phones.every(p => p.flight?.over)) { t.run(500); if (t.now > 200_000) throw new Error('never ended') }
    t.phones[who].again(t.time(who)); t.run(500)
    for (const p of t.phones) { expect(p.flight!.over).toBe(false); expect(p.flight!.score).toEqual([0, 0]) }
  }
})
test('nonsense from the line is ignored', () => {
  const p = new PongCore(0, 'a')
  for (const x of [null, 1, 'x', {}, { id: 'b', s: 1, t: NaN, p: 1, r: 1 }, { id: 'b', s: 1, t: 1, p: 1, r: 1, e: ['x', 1], f: { n: 1e99 } }]) p.receive(x, 1)
  expect(p.flight).toBeNull()
})
