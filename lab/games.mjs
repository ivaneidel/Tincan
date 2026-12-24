// Bots play whole games through the real interface, in two Chromes on this computer.
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
import { startRelay, startStun, startWeb } from './infra.mjs'
fs.mkdirSync('.lab/shots', { recursive: true })
await startRelay(7452, '127.0.0.1'); await startStun(3492); await startWeb('dist', 5320)
const url = 'http://localhost:5320/', t0 = Date.now(), errors = []
const check = (ok, what) => { console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${ok ? 'ok    ' : 'FAIL  '}${what}`); if (!ok) throw new Error(what) }
const br = await chromium.launch({ channel: 'chrome' })
const open = async (name, lang, colorScheme, viewport) => {
  const c = await br.newContext({ viewport, deviceScaleFactor: 2, colorScheme, hasTouch: true })
  await d.setup(c, { name, lang, relays: ['ws://127.0.0.1:7452'], stun: ['stun:127.0.0.1:3492'] })
  const p = await c.newPage(); p.on('pageerror', e => errors.push(String(e))); await p.goto(url); return p
}
let a, b
try {
  a = await open('Ana', 'en', 'light', { width: 390, height: 780 }); b = await open('Beto', 'es', 'dark', { width: 375, height: 600 })
  const shot = async (p, n) => { await p.screenshot({ path: `.lab/shots/${n}.png` }); const wide = await d.tooWide(p); if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`) }
  const link = await d.invite(a); await b.goto('about:blank'); await b.goto(link); await b.click('.btn.primary')
  await Promise.all([d.waitRoute(a, 'direct'), d.waitRoute(b, 'direct')])
  const join = async key => { await d.openGame(a, key); await b.waitForSelector('.invite:not([hidden])'); await b.click('.invite') }

  await a.click('.chat .bar > .icon-btn:last-child'); await shot(a, '20-games'); await a.click('dialog .icon-btn')
  await join('generala'); await Promise.all([d.botGenerala(a), d.botGenerala(b)])
  await d.waitFilled(a, 9); await d.stopBot(a); await d.stopBot(b); await a.waitForTimeout(400)
  await Promise.all([shot(a, '21-generala'), shot(b, '22-generala-small-es')])
  const before = await d.card(b); await b.reload(); await b.click('.contact'); await b.waitForSelector('.composer')
  await d.waitRoute(b, 'direct', 30000); await d.openGame(b, 'generala'); await b.waitForTimeout(700)
  check(JSON.stringify((await d.card(b)).rows) === JSON.stringify(before.rows) && before.sum[0] + before.sum[1] > 0, 'Generala: a reload keeps the game')
  for (const p of [a, b]) check(await p.evaluate(() => { const g = document.querySelector('.go').getBoundingClientRect(); return g.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth }), 'Generala: the roll button fits on screen')
  await Promise.all([d.botGenerala(a), d.botGenerala(b)]); await Promise.all([d.waitFilled(a, 22, 60000), d.waitFilled(b, 22, 60000)])
  const [ca, cb] = [await d.card(a), await d.card(b)]
  check(JSON.stringify(ca.rows) === JSON.stringify(cb.rows.map(r => [r[1], r[0]])) && ca.sum[0] === cb.sum[1], `Generala: a whole game, equal on both (${ca.sum.join(' : ')}): "${ca.say}" / "${cb.say}"`)
  await d.stopBot(a); await d.stopBot(b); await b.click('.go'); await a.waitForFunction(() => [...document.querySelectorAll('.sum b')].every(x => x.textContent === '0')); check(true, 'Generala: a new game starts for both')
  // A 1 that lands on 1 used to look as if it had not been rolled.
  const who = await a.$('.turn.mine') ? a : b, seen = await who.evaluate(async () => {
    const real = Math.random, go = document.querySelector('.go'), die = document.querySelector('.die'), dots = () => die.querySelectorAll('circle').length, wait = ms => new Promise(r => setTimeout(r, ms))
    Math.random = () => 0; go.click(); await wait(600); const before = dots(), during = new Set()
    const o = new MutationObserver(() => during.add(dots())); o.observe(die, { childList: true })
    go.click(); await wait(120); const turning = getComputedStyle(die).rotate; await wait(500); o.disconnect(); Math.random = real
    return { before, during: [...during], turning, after: dots(), still: !die.classList.contains('tumble') }
  })
  check(seen.before === 1 && seen.after === 1 && seen.during.length >= 5 && !['none', '0deg'].includes(seen.turning) && seen.still, `Generala: a 1 that lands on 1 visibly rolls (${seen.during.join(' ')})`)
  await d.leaveGame(a); await d.leaveGame(b)

  await join('shapes'); await a.waitForSelector('.target svg'); await a.waitForTimeout(150); await Promise.all([shot(a, '23-shapes'), shot(b, '24-shapes-small-es')])
  const wrong = await a.evaluate(() => { const want = document.querySelector('.target path').getAttribute('d'); const c = [...document.querySelectorAll('.cell')].find(c => c.querySelector('path').getAttribute('d') !== want); c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return document.querySelector('.note').textContent })
  check(/One second/.test(wrong), 'Shapes: a wrong tap says what it costs')
  await d.botShapes(a, 150); await d.botShapes(b, 330)
  await b.waitForFunction(() => +document.querySelector('.score').textContent.split(' : ')[1] >= 2, null, { timeout: 30000 }); await a.waitForSelector('.cell.right'); await shot(a, '25-shapes-result')
  await Promise.all([a, b].map(p => p.waitForSelector('.shapes .btn:not([hidden])', { timeout: 50000 })))
  const [sa, sb] = [await d.score(a), await d.score(b)]
  check(sa[0] === 5 && sa[0] === sb[1] && sa[1] === sb[0], `Shapes: the quicker bot wins, equal on both (${sa.join(' : ')})`)
  await b.click('.shapes .btn'); await a.waitForFunction(() => document.querySelector('.score').textContent === '0 : 0'); check(true, 'Shapes: a new match starts for both')
  await d.stopBot(a); await d.stopBot(b); await d.leaveGame(a); await a.waitForSelector('.composer')
  await a.waitForSelector('.invite:not([hidden])'); await d.leaveGame(b); await a.waitForSelector('.invite', { state: 'hidden', timeout: 3000 }); check(true, 'leaving a game withdraws the invitation at once')
  check(!errors.length, 'no page errors' + errors.join(' | ')); console.log('PASS games')
} catch (e) { console.log('FAILED ' + e.message.split('\n')[0]); await a?.screenshot({ path: '.lab/shots/fail-a.png' }); await b?.screenshot({ path: '.lab/shots/fail-b.png' }); process.exitCode = 1 }
await br.close(); process.exit()
