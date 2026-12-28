// Truco for 2, 4 and 6 in Chrome on this computer, played by bots through the real buttons.
//   node lab/truco.mjs [2|4|6]
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
import { startRelay, startStun, startWeb } from './infra.mjs'

fs.mkdirSync('.lab/shots', { recursive: true })
const size = Number(process.argv[2] ?? 2), url = `http://localhost:${5350 + size}/`, relay = 7460 + size, stun = 3500 + size
await startRelay(relay, '127.0.0.1')
await startStun(stun)
await startWeb('dist', 5350 + size)
const t0 = Date.now(), errors = [], ps = [], NAMES = ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede'].slice(0, size)
const check = (ok, what) => {
  console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${ok ? 'ok    ' : 'FAIL  '}${what}`)
  if (!ok) throw new Error(what)
}
const br = await chromium.launch({ channel: 'chrome' })
const shot = async (p, n) => {
  await p.screenshot({ path: `.lab/shots/${n}.png` })
  const wide = await d.tooWide(p)
  if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`)
}
const each = fn => Promise.all(ps.map(fn)), small = i => i === 1
try {
  for (const [i, name] of NAMES.entries()) {
    const c = await br.newContext({ viewport: small(i) ? { width: 375, height: 620 } : { width: 390, height: 780 }, deviceScaleFactor: 2, colorScheme: small(i) ? 'dark' : 'light' })
    await d.setup(c, { name, lang: small(i) ? 'es' : 'en', relays: [`ws://127.0.0.1:${relay}`], stun: [`stun:127.0.0.1:${stun}`] })
    const p = await c.newPage()
    p.on('pageerror', e => errors.push(`${name}: ${e}`))
    await p.goto(url)
    ps.push(p)
    if (!i) continue
    await d.home(ps[0])
    const link = await d.invite(ps[0])
    await p.goto('about:blank')
    await p.goto(link)
    await p.click('.btn.primary')
    await p.waitForSelector('.composer')
  }
  const [a, b] = ps
  if (size > 2) {
    await d.makeGroup(a, 'Truco')
    await Promise.all(ps.slice(1).map(p => d.joinGroup(p)))
    await each(p => d.waitAll(p, size))
  }
  await each(p => d.waitRoute(p, 'direct', 40000))
  await d.openGame(a, 'truco')
  await Promise.all(ps.slice(1).map(async p => { await p.waitForSelector('.invite:not([hidden])'); await p.click('.invite') }))
  if (size > 2) {
    await a.waitForFunction(n => document.querySelectorAll('.lobby input').length === n, size)
    for (let i = 0; i < size; i++) await a.locator('.lobby input').nth(i).check()
    await shot(a, `50-truco${size}-lobby`)
    await a.click('[data-act=start]')
  }
  await a.waitForTimeout(1500)
  await shot(a, `51-truco${size}-kings`)
  await each(p => p.waitForFunction(() => /king|rey|together|juntos/i.test(document.querySelector('.middle').textContent), null, { timeout: 20000 }))
  await shot(b, `52-truco${size}-teams-es`)
  for (const p of ps) if (await p.locator('[data-act=deal]').count()) { await p.click('[data-act=deal]'); break }
  await each(p => p.waitForFunction(() => document.querySelectorAll('.mano .naipe').length === 3))
  const flying = await a.evaluate(() => document.getAnimations().filter(x => x.effect.target.classList?.contains('naipe')).length)
  await a.waitForTimeout(size === 6 ? 420 : 250)
  await a.screenshot({ path: `.lab/shots/70-deal${size}.png` })
  await each(p => p.waitForFunction(() => !document.querySelector('.covered') && !document.getAnimations().some(x => x.effect.target.classList?.contains('naipe')), null, { timeout: 6000 }))
  check(flying > 0, 'the cards are seen being dealt, and end up in place')
  const know = await each(p => d.truco(p)), hands = know.map(k => k.secret.cards)
  check(new Set(hands.flat()).size === size * 3, `${size} hands of three, no card twice`)
  check(know.filter(k => k.secret.deck).length === 1, "only the dealer's phone holds the whole deal")
  check(know.every((k, i) => k.shown.every(c => hands[i].includes(c)) && !JSON.stringify(k.s.hand).includes('"card"')), 'each screen shows only its own cards, and the shared state has none')
  const faceUp = await each(p => p.locator('.felt .naipe:not(.back)').count())
  check(faceUp.every(x => x === 0), 'the others are face down')

  if (size > 2) {
    const heard = p => p.$$eval('.signs [data-sign]', e => e.map(x => x.dataset.sign)), team = know[0].s.players.map((_, i) => i % 2), at = await each(p => p.evaluate(() => [...document.querySelectorAll('.seat')].findIndex(x => x.classList.contains('p0'))))
    await a.click('.sign')
    await a.waitForTimeout(700)
    const seen = await each(heard), mine = at.map(i => team[i] === team[at[0]])
    check(seen.every((x, i) => (x.length > 0) === mine[i]) && seen.every((x, i) => !mine[i] || x.join() === seen[0].join()), `signs reach only the partners (${seen[0].join(', ')})`)
    const mate = ps[mine.findIndex((x, i) => x && i > 0)], rivalState = JSON.stringify(await d.truco(ps[mine.indexOf(false)]))
    check(!/sign|brows|wink|blind/.test(rivalState), "nothing about them is on the rivals' phones")
    await shot(a, `71-signs${size}`); await shot(mate, `72-signs${size}-mate`)
    await a.waitForTimeout(3900)
    check((await each(heard)).every(x => !x.length), 'and they fade by themselves')
  } else check(await a.locator('.sign').isHidden(), 'no sign button with two players')

  // Someone calls; the answer buttons appear only for the other team.
  const turn = await each(p => p.locator('.mano .naipe:not(.still)').count()), mano = ps[turn.findIndex(Boolean)]
  await mano.click('[data-act=envido]')
  await a.waitForTimeout(400)
  const may = await each(p => p.locator('[data-act=quiero]').count())
  check(may.filter(Boolean).length === size / 2, 'only the other team can answer')
  const rival = ps[may.findIndex(Boolean)]
  await shot(rival, `53-truco${size}-answer`)
  await rival.click('[data-act=quiero]')
  await a.waitForTimeout(400)
  await shot(mano, `54-truco${size}-points`)
  await each(p => d.botTruco(p, 70))
  await a.waitForTimeout(1200)
  await each(p => d.stopBot(p))
  await a.waitForTimeout(300)
  await shot(a, `55-truco${size}-table`)
  await shot(b, `56-truco${size}-table-small-es`)

  if (size === 4) {
    // Whoever holds the deal leaves in the middle of a hand; the other three must be able to go on.
    const s = (await d.truco(a)).s, holds = await each(p => d.truco(p).then(k => !!k.secret.deck)), out = Math.max(1, holds.indexOf(true))
    await ps[out].close()
    ps.splice(out, 1)
    await each(p => d.botTruco(p, 90, 0.05))
    await d.trucoTotal(ps[0], s.score[0] + s.score[1] + 3, 90000)
    check(true, `the others go on after ${NAMES[out]} left`)
    await each(p => d.stopBot(p))
  } else {
    if (size === 2) {
      await b.reload()
      await b.click('.contact')
      await d.waitRoute(b, 'direct', 30000)
      await d.openGame(b, 'truco')
      await b.waitForTimeout(600)
      check((await d.truco(b)).s.k > 0, 'a reload keeps the game')
    }
    let pica = 0
    const look = setInterval(() => {
      if (size !== 6) return
      d.truco(a).then(async k => { if (k?.s.kind === 'pica' && !pica++) await a.screenshot({ path: '.lab/shots/57-truco6-pica.png' }) }).catch(() => {})
    }, 150)
    await each(p => d.botTruco(p, 45, 0.2))
    await each(p => p.waitForSelector('.end[open]', { timeout: 100000 }))
    clearInterval(look)
    await a.waitForTimeout(400)
    const ends = await each(p => d.truco(p)), s = ends[0].s
    check(ends.every(k => JSON.stringify(k.s) === JSON.stringify(s)) && Math.max(...s.score) === 30, `a whole game, equal on every phone (${s.score.join(' : ')}, ${s.k} deals)`)
    if (size === 6) check(pica > 0, 'with pica pica in it')
    const can = await each(p => d.mayRestart(p))
    check(can.filter(Boolean).length === size / 2, 'only the winning team can start again')
    await shot(a, `58-truco${size}-end`)
    await shot(b, `59-truco${size}-end-es`)
    await each(p => d.stopBot(p))
    await d.restart(ps)
    await each(p => p.waitForSelector('.end[open]', { state: 'detached' }))
    check(true, 'and a new one starts for all')
  }
  check(!errors.length, 'no page errors ' + errors.join(' | '))
  console.log(`PASS truco ${size}`)
} catch (e) {
  console.log(`FAILED truco ${size}: ` + e.message.split('\n')[0])
  await each((p, i) => p.screenshot({ path: `.lab/shots/fail-t${size}-${i}.png` }).catch(() => {}))
  process.exitCode = 1
}
await br.close()
process.exit()
