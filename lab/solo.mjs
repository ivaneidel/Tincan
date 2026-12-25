// Playing alone against the machine, with no network at all.   node lab/solo.mjs [truco|generala]
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
import { startWeb } from './infra.mjs'

fs.mkdirSync('.lab/shots', { recursive: true })
const key = process.argv[2] ?? 'truco', port = key === 'truco' ? 5361 : 5362, t0 = Date.now(), errors = []
await startWeb('dist', port)
const check = (ok, what) => {
  console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${ok ? 'ok    ' : 'FAIL  '}${what}`)
  if (!ok) throw new Error(what)
}
const br = await chromium.launch({ channel: 'chrome' }), c = await br.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 })
await d.setup(c, { name: 'Ana', lang: 'es', relays: [], stun: [] })
const p = await c.newPage()
p.on('pageerror', e => errors.push(String(e)))
const shot = async n => {
  await p.screenshot({ path: `.lab/shots/${n}.png` })
  const wide = await d.tooWide(p)
  if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`)
}
const start = async () => { await p.click('.bar .solo'); await p.click(`[data-game=${key}]`) }
const kept = async who => { const x = await p.evaluate(k => JSON.parse(localStorage.getItem(k)), `tincan.game.${key}.solo${who}`); return key === 'generala' ? { s: x } : x }
try {
  await p.goto(`http://localhost:${port}/`)
  await p.evaluate(() => navigator.serviceWorker.ready)
  await c.setOffline(true)
  await p.reload()
  await shot('60-home-solo')
  await p.click('.bar .solo')
  await shot('61-solo-menu')
  await p.click('dialog .icon-btn')
  await start()
  if (key === 'truco') {
    await p.waitForFunction(() => document.querySelector('[data-act=deal]') || document.querySelectorAll('.mano .naipe').length === 3, null, { timeout: 25000 })
    if (await p.locator('[data-act=deal]').count()) await p.click('[data-act=deal]')
    await p.waitForFunction(() => document.querySelectorAll('.mano .naipe').length === 3)
    // It thinks for a moment before it asks for its cards.
    await p.waitForFunction(() => { const get = w => JSON.parse(localStorage.getItem('tincan.game.truco.solo' + w)), a = get(''), b = get('.machine'); return a && b && b.key === `${a.s.g}.${a.s.k}.${a.s.by}` && b.cards }, null, { timeout: 15000 })
    const mine = await kept(''), theirs = await kept('.machine'), key = `${mine.s.g}.${mine.s.k}.${mine.s.by}`
    check(theirs.key === key && theirs.cards.length === 3 && theirs.cards.every(x => !mine.secret.cards.includes(x)), 'both have a hand, with no card in common')
    const iDealt = mine.s.players[mine.s.by] === '0'
    check(iDealt ? theirs.deck === null && mine.secret.deck !== null : theirs.deck !== null && mine.secret.deck === null, `only the side that dealt (${iDealt ? 'me' : 'the machine'}) holds the deck`)
    check(await p.locator('.felt .naipe:not(.back)').count() === mine.s.hand.tricks.flatMap(t => t.plays).length, 'its cards stay face down until played')
    await shot('62-solo-truco')
    await d.botTruco(p, 120, 0.1)
    await p.waitForTimeout(6000)
    await d.stopBot(p)
    await p.reload()
    await start()
    await p.waitForTimeout(1500)
    check((await kept('')).s.g === mine.s.g, 'a reload keeps the match')
    await d.botTruco(p, 120, 0.1)
  } else {
    await p.waitForFunction(() => document.querySelectorAll('.cat[data-cat]').length === 11)
    await d.botGenerala(p, 60)
    await d.waitFilled(p, 6, 60000)
    await shot('63-solo-generala')
  }
  // Giving up a game half way: cancelling changes nothing, confirming starts from zero and it can be played on.
  await d.stopBot(p)
  // The careless bot may have lost already; the result box would cover the button.
  if (await p.locator('.end[open]').count()) await p.click('.end .bar .icon-btn')
  const old = (await kept('')).s.g
  await p.click('.bar .restart')
  await shot(`65-solo-${key}-restart`)
  await p.click('dialog .pair .btn:not(.danger)')
  await p.waitForTimeout(300)
  check((await kept('')).s.g === old, 'cancelling keeps the game')
  await p.click('.bar .restart')
  await p.click('dialog .pair .danger')
  await p.waitForTimeout(500)
  const fresh = (await kept('')).s
  check(fresh.g > old && (fresh.score ?? fresh.cards.flatMap(c => Object.values(c))).every(v => !v), 'ending it starts another from zero')
  if (key === 'truco') await d.botTruco(p, 120, 0.1); else await d.botGenerala(p, 60)
  // The rest at speed: a person's pace would take many minutes.
  await p.evaluate(() => { const real = performance.now.bind(performance), from = real(); performance.now = () => from + (real() - from) * 12 })
  await p.waitForSelector('.end[open]', { timeout: 100000 })
  await d.stopBot(p)
  await p.waitForTimeout(300)
  await shot(`64-solo-${key}-end`)
  const rows = await p.$$eval('.ranking li', l => l.map(x => x.textContent))
  check(rows.length === 2, `played to the end: ${rows.join(', ')}`)
  check(await d.mayRestart(p), 'I can start again even if the machine won')
  await p.click('.end .btn.primary')
  await p.waitForSelector('.end[open]', { state: 'detached' })
  await d.leaveGame(p)
  await p.waitForSelector('.home')
  check(!errors.length, 'no page errors ' + errors.join(' | '))
  console.log(`PASS solo ${key}`)
} catch (e) {
  console.log(`FAILED solo ${key}: ` + e.message.split('\n')[0] + ' ' + errors.join(' | '))
  await p.screenshot({ path: `.lab/shots/fail-solo-${key}.png` }).catch(() => {})
  process.exitCode = 1
}
await br.close()
process.exit()
