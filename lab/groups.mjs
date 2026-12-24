// Six phones in one group, in Chrome on this computer.
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
import { startRelay, startStun, startWeb } from './infra.mjs'
fs.mkdirSync('.lab/shots', { recursive: true })
await startRelay(7453, '127.0.0.1'); await startStun(3493); await startWeb('dist', 5330)
const url = 'http://localhost:5330/', t0 = Date.now(), errors = []
const check = (ok, what) => { console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${ok ? 'ok    ' : 'FAIL  '}${what}`); if (!ok) throw new Error(what) }
const br = await chromium.launch({ channel: 'chrome' }), ps = []
const shot = async (p, n) => { await p.screenshot({ path: `.lab/shots/${n}.png` }); const wide = await d.tooWide(p); if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`) }
try {
  for (const [i, name] of ['Ana', 'Beto', 'Caro', 'Dani', 'Eli', 'Fede'].entries()) {
    const c = await br.newContext({ viewport: { width: 390, height: i === 1 ? 667 : 780 }, deviceScaleFactor: 2, colorScheme: i === 1 ? 'dark' : 'light' })
    await d.setup(c, { name, lang: i === 1 ? 'es' : 'en', relays: ['ws://127.0.0.1:7453'], stun: ['stun:127.0.0.1:3493'] })
    const p = await c.newPage(); p.on('pageerror', e => errors.push(`${name}: ${e}`)); await p.goto(url); ps.push(p)
    if (i) { await d.home(ps[0]); const link = await d.invite(ps[0]); await p.goto('about:blank'); await p.goto(link); await p.click('.btn.primary'); await p.waitForSelector('.composer') }
  }
  const [a, b, c, dd, e, f] = ps, each = fn => Promise.all(ps.map(fn))
  await d.home(a); await a.click('.new-group'); await a.fill('.form input[type=text]', 'Asado'); await a.check('.tick input'); await shot(a, '30-new-group')
  await d.makeGroup(a, 'Asado'); await d.home(b); await b.click('.contact.group'); await shot(b, '31-invited-es')
  await Promise.all(ps.slice(1).map(p => d.joinGroup(p))); await each(p => d.waitAll(p, 6)); check(true, 'six phones, all present to each other')
  await each(p => d.waitRoute(p, 'direct', 40000)); check(true, '15 direct lines, 5 on each phone')
  await d.say(a, 'Who brings the salad?'); await d.waitHeard(b, 1); await d.say(b, 'Yo'); await d.say(b, 'Y el pan'); await d.waitHeard(c, 3); await d.say(c, 'I will bring dessert'); await d.waitHeard(a, 3); await d.waitDelivered(a); await a.waitForTimeout(200)
  await shot(a, '32-group-chat'); await shot(b, '33-group-chat-dark-es'); await a.click('.peer'); await shot(a, '34-members'); await a.click('dialog .bar .icon-btn')
  check((await c.$$eval('.msg.in .by', x => x.map(y => y.textContent))).join() === 'Ana,Beto', 'a name is shown once per run of messages')

  await d.openGame(a, 'generala'); await b.waitForSelector('.invite:not([hidden])'); await Promise.all(ps.slice(1).map(p => p.click('.invite')))
  for (const n of ['Beto', 'Caro', 'Dani', 'Eli', 'Fede']) await d.waitText(a, '.turn', n)
  await shot(a, '35-generala-lobby'); await d.go(a); await each(p => d.botGenerala(p, 40)); await each(p => d.waitFilled(p, 20)); await each(p => d.stopBot(p)); await a.waitForTimeout(400)
  await shot(a, '36-generala-six'); await shot(b, '37-generala-six-small-es')
  await f.close(); ps.pop(); await each(p => d.botGenerala(p, 40))
  // Fede is gone: someone has to skip his turns, or the game would never end.
  const skipper = setInterval(() => a.evaluate(() => { const g = document.querySelector('.go'); if (g?.dataset.l === 'Skip their turn' && !g.disabled) { window.__skips = (window.__skips ?? 0) + 1; g.click() } }).catch(() => {}), 100)
  await each(p => d.waitFilled(p, 66, 90000)); clearInterval(skipper)
  const cards = await each(p => d.card(p)), sums = cards.map(x => [...x.sum].sort((x, y) => x - y).join())
  check(sums.every(s => s === sums[0]) && cards[0].sum.length === 6, `Generala: finished by five after one left, equal everywhere (${sums[0]}), ${await a.evaluate(() => window.__skips)} turns skipped`)
  check(await b.evaluate(() => { const g = document.querySelector('.go').getBoundingClientRect(); return g.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth }), 'six columns fit a small phone')
  await each(p => p.waitForSelector('.end[open]')); await a.waitForTimeout(300); await shot(a, '41-generala-group-end')
  const best = Math.max(...cards[0].sum), can = await each(p => d.mayRestart(p)); check(cards.every((x, i) => can[i] === (x.sum[0] === best)) || cards.every(x => x.sum[0] !== best), `only the winner may restart (${can.join()})`)
  await each(p => p.click('.end .bar .icon-btn')); await each(p => d.stopBot(p)); await each(p => d.leaveGame(p))

  await each(p => d.openGame(p, 'shapes')); for (const n of ['Beto', 'Caro', 'Dani', 'Eli']) await d.waitText(a, '.note', n)
  await a.click('.ask .btn:not([hidden])'); await a.waitForSelector('.target svg'); await a.waitForTimeout(100); await shot(b, '38-shapes-five-small-es')
  await Promise.all(ps.map((p, i) => d.botShapes(p, 500 - i * 90))); await each(p => p.waitForSelector('.end[open]', { timeout: 60000 }))
  const chips = await each(p => d.chips(p)); await shot(a, '39-shapes-over')
  check(chips[0].Eli === 5 && chips.every(x => Object.values(x).reduce((p, q) => p + q) === 5), `Shapes: five players, same score everywhere (${JSON.stringify(chips[0])})`)
  await each(p => d.stopBot(p)); await each(p => p.click('.end .btn:not(.primary)')); check(!await a.$('.end'), 'the box leads back to the chat')

  await e.click('.peer'); await e.click('dialog .btn.danger'); await e.click('dialog .btn.danger'); await e.waitForSelector('.home'); await d.waitText(a, '.peer small', 'of 5'); check(true, 'Eli leaves and the others see it')
  await a.click('.peer'); await a.click('.members li:has-text("Dani") .icon-btn'); await a.click('dialog .btn.danger'); await dd.waitForFunction(() => document.querySelector('.composer').hidden); check(true, 'Ana removes Dani, whose chat closes')
  await b.reload(); await d.openGroup(b); await d.waitText(b, '.peer small', 'de 4'); await d.say(a, 'just us'); await d.waitHeard(b, 3); check(true, 'a reload keeps the group')
  await d.home(a); await a.waitForTimeout(200); await shot(a, '40-home')
  check(!errors.length, 'no page errors' + errors.join(' | ')); console.log('PASS groups')
} catch (e) { console.log('FAILED ' + e.message.split('\n')[0]); await Promise.all(ps.map((p, i) => p.screenshot({ path: `.lab/shots/fail-g${i}.png` }).catch(() => {}))); process.exitCode = 1 }
await br.close(); process.exit()
