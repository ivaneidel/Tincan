// Doodle in Chrome on this computer: real strokes, and guesses typed into the box.
//   node lab/doodle.mjs [2|4|relay|solo]     relay: three phones without any direct line
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import { WORDS } from '../src/games/words.ts'
import * as d from './drive.mjs'
import { startRelay, startStun, startWeb } from './infra.mjs'

fs.mkdirSync('.lab/shots', { recursive: true })
const mode = process.argv[2] ?? '2', at = ['2', '4', 'relay', 'solo'].indexOf(mode), relayed = mode === 'relay', size = relayed ? 3 : mode === 'solo' ? 1 : Number(mode)
const web = 5370 + at, relay = 7480 + at, stun = 3520 + at, url = `http://localhost:${web}/`
await startRelay(relay, '127.0.0.1'); await startStun(stun); await startWeb('dist', web)
const t0 = Date.now(), errors = [], ps = [], NAMES = ['Ana', 'Beto', 'Caro', 'Dani'].slice(0, size)
const check = (ok, what) => { console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${ok ? 'ok    ' : 'FAIL  '}${what}`); if (!ok) throw new Error(what) }
const br = await chromium.launch({ channel: 'chrome' }), each = fn => Promise.all(ps.map(fn))
const shot = async (p, n) => { await p.screenshot({ path: `.lab/shots/${n}.png` }); const wide = await d.tooWide(p); if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`) }
const kept = p => p.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('tincan.game.doodle.')); return JSON.parse(localStorage.getItem(k)) })
const until = async (fn, what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await ps[0].waitForTimeout(100) } throw new Error('never: ' + what) }
/** A house, with the mouse. */
async function draw(p) {
  const r = await p.locator('.paper').boundingBox(), go = async pts => { const [x, y] = pts[0]; await p.mouse.move(r.x + x * r.width, r.y + y * r.height); await p.mouse.down(); for (const [x, y] of pts.slice(1)) await p.mouse.move(r.x + x * r.width, r.y + y * r.height, { steps: 8 }); await p.mouse.up() }
  await go([[.25, .5], [.25, .85], [.75, .85], [.75, .5]])
  await p.locator('.ink').nth(1).click(); await p.click('.thick')
  await go([[.18, .52], [.5, .2], [.82, .52]])
  await p.locator('.ink').nth(2).click(); await go([[.45, .85], [.45, .65], [.58, .65], [.58, .85]])
}
/** Share of the sheet that is not paper, on a coarse grid that forgives antialiasing. */
const picture = p => p.evaluate(() => { const c = document.querySelector('.paper'), s = document.createElement('canvas'); s.width = s.height = 32; const g = s.getContext('2d'); g.drawImage(c, 0, 0, 32, 32); return [...g.getImageData(0, 0, 32, 32).data] })
const alike = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length
const answer = async (p, text) => { await p.fill('.guess input', text); await p.press('.guess input', 'Enter') }

async function solo() {
  const p = ps[0]
  await p.evaluate(() => navigator.serviceWorker.ready); await p.context().setOffline(true); await p.reload()
  await p.click('.bar .solo'); await shot(p, '80-solo-menu'); await p.click('[data-game=doodle]'); await shot(p, '81-doodle-solo-start')
  check(await p.$eval('input[name=level]:checked', e => e.value) === '1', 'medium by default'); await p.click('input[name=count][value="3"]'); await p.click('.start')
  for (let i = 0; i < 3; i++) {
    check(!/Draw:|Dibujá:/.test(await p.textContent('.say')), 'the word is hidden until asked for')
    await p.click('.reveal'); check(await p.locator('.done').isDisabled(), 'an empty sheet cannot be done')
    if (i === 1) { await p.waitForSelector('.reveal:visible', { timeout: 33000 }); check(true, 'half a minute ends the word') }
    else { await draw(p); if (!i) await shot(p, '82-doodle-solo-draw'); await p.waitForTimeout(1000); await p.click('.done') }
  }
  await shot(p, '83-doodle-solo-end')
  const times = await p.$$eval('.ranking b', l => l.map(x => parseFloat(x.textContent) || 30)), avg = parseFloat(await p.textContent('.say'))
  check(times.length === 3 && times[1] === 30 && Math.abs(avg - times.reduce((a, b) => a + b) / 3) < 0.11, `the average is right: ${times.join(', ')} give ${avg}`)
  await p.click('.again'); await p.waitForSelector('.start:visible'); await d.leaveGame(p); await p.waitForSelector('.home')
}

async function match() {
  const [a, b] = ps
  if (size > 2) { await d.makeGroup(a, 'Doodle'); await Promise.all(ps.slice(1).map(p => d.joinGroup(p))); await each(p => d.waitAll(p, size)) }
  if (!relayed) await each(p => d.waitRoute(p, 'direct', 40000))
  await d.openGame(a, 'doodle')
  await Promise.all(ps.slice(1).map(async p => { await p.waitForSelector('.invite:not([hidden])', { timeout: 30000 }); await p.click('.invite') }))
  if (size > 2) await a.waitForFunction(n => (document.querySelector('.say').textContent.match(/,/g) ?? []).length === n - 2, size, { timeout: 30000 }); else await a.waitForSelector('.start:not(:disabled)')
  check(await a.$eval('input[name=turns]:checked', e => e.value) === (size > 2 ? '2' : '4') && await a.$eval('input[name=secs]:checked', e => e.value) === '90' && await a.$eval('input[name=level]:checked', e => e.value) === '1', 'sensible settings are chosen already')
  const level = size === 2 ? 1 : relayed ? 0 : 2; await a.click(`input[name=level][value="${level}"]`); await a.click('input[name=turns][value="1"]'); await a.click('input[name=secs][value="60"]'); await shot(a, `84-doodle-${mode}-lobby`); await a.click('.start')

  const words = []
  for (let turn = 0; turn < size; turn++) {
    await until(async () => (await each(p => kept(p))).every(k => k.s.turn === turn && k.s.g), 'the turn reaches everyone')
    await until(async () => (await each(p => p.locator('.words .btn').count())).some(Boolean), 'words to pick')
    const offers = await each(p => p.locator('.words .btn').count()), who = offers.indexOf(3), artist = ps[who], rest = ps.filter(p => p !== artist)
    check(offers.filter(Boolean).length === 1, `turn ${turn + 1}: only ${NAMES[who]} picks`)
    check((await kept(artist)).secret.options.every(w => WORDS.find(x => x.en === w).level === level), 'words of the chosen difficulty')
    if (turn === 1) await shot(artist, `85-doodle-${mode}-pick`)
    await artist.locator('.words .btn').nth(turn % 3).click(); await artist.waitForSelector('.tools:visible')
    const { word } = (await kept(artist)).secret; words.push(word)
    await Promise.all(rest.map(p => p.waitForSelector('.guess:visible', { timeout: 15000 })))
    await draw(artist)
    const want = await picture(artist), began = Date.now()
    await until(async () => (await Promise.all(rest.map(picture))).every(x => alike(x, want) < 4), 'the same drawing everywhere', 25000)
    check(alike(want, Array(want.length).fill(253)) > 5, `the others see the drawing (${((Date.now() - began) / 1000).toFixed(1)} s after the last stroke)`)
    check((await Promise.all(rest.map(p => p.evaluate(w => JSON.stringify(localStorage).includes(`"word":"${w}"`), word)))).every(x => !x), 'and the word is not on their phones')
    if (turn === 0) {
      const full = want
      await artist.click('.clear'); await artist.waitForTimeout(200); check(alike(await picture(artist), full) > 5, 'clearing empties the sheet'); await artist.click('.undo')
      await until(async () => (await Promise.all(rest.map(picture))).every(x => alike(x, full) < 4), 'clear and undo everywhere', 25000); check(true, 'and undo brings it back, for everyone')
      // Whoever reloads gets all of it again.
      await rest[0].reload(); await rest[0].click(size > 2 ? '.contact.group' : '.contact'); await rest[0].waitForSelector('.composer')
      await d.openGame(rest[0], 'doodle'); await until(async () => alike(await picture(rest[0]).catch(() => full.map(() => 0)), full) < 4, 'the drawing after a reload', 40000); check(true, 'a viewer who reloads sees it again')
      if (size === 2) {
        await artist.reload(); await artist.click('.contact'); await d.waitRoute(artist, 'direct', 30000); await d.openGame(artist, 'doodle'); await artist.waitForSelector('.tools:visible'); await artist.waitForTimeout(300)
        check(alike(await picture(artist), full) < 4 && (await kept(artist)).secret.word === word, 'whoever draws can reload too')
      }
      await rest[0].waitForSelector('.guess:visible')
    }
    await answer(rest[0], 'zzz wrong'); await until(async () => (await artist.textContent('.said')).includes('zzz wrong'), 'the wrong guess arrives'); check((await kept(artist)).s.turn === turn, 'a wrong guess is shown and changes nothing')
    if (turn === 0) { await shot(artist, `86-doodle-${mode}-artist`); await each((p, i) => p !== artist && shot(p, `87-doodle-${mode}-guess-${i}`))
      // As with the keyboard open.
      const v = rest[0].viewportSize(); await rest[0].setViewportSize({ width: v.width, height: 330 }); await rest[0].waitForTimeout(400); await shot(rest[0], `88-doodle-${mode}-keyboard`)
      const fit = await rest[0].evaluate(() => { const p = document.querySelector('.paper').getBoundingClientRect(), i = document.querySelector('.guess').getBoundingClientRect(); return { paper: p.height, over: p.bottom > i.top + 1, out: i.bottom > innerHeight } })
      check(fit.paper > 120 && !fit.over && !fit.out, `with the keyboard open the drawing is still ${Math.round(fit.paper)} px`); await rest[0].setViewportSize(v)
    }
    if (turn === 1 && size === 2) {
      // Time runs out: move the end into the past and open the game again.
      await artist.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('tincan.game.doodle.')), v = JSON.parse(localStorage.getItem(k)); v.secret.ends = Date.now() - 1; localStorage.setItem(k, JSON.stringify(v)); location.reload() })
      await artist.waitForSelector('.contact'); await artist.click('.contact'); await artist.waitForSelector('.composer'); await d.openGame(artist, 'doodle')
    } else if (turn === 1 && size === 4) {
      const left = artist; await d.leaveGame(left); const other = rest[1]; await other.waitForSelector('.foot-area > .btn:visible', { timeout: 15000 }); await other.click('.foot-area > .btn:visible')
      await until(async () => (await kept(other)).s.turn === 2, 'the turn is skipped'); check((await kept(other)).s.last.word === null, 'the others go on without whoever left')
      await d.openGame(left, 'doodle')
    } else await answer(rest[rest.length - 1], `the ${word.toUpperCase()}`)
  }
  await each(p => p.waitForSelector('.end[open]', { timeout: 30000 })); await a.waitForTimeout(400)
  const ends = (await each(kept)).map(k => k.s), s = ends[0]
  check(ends.every(x => JSON.stringify(x) === JSON.stringify(s)) && s.phase === 'over', `a whole game, equal on every phone (${s.score.join(', ')}; ${words.join(', ')})`)
  check(s.score.reduce((x, y) => x + y) === 2 * (relayed ? size : size - 1), 'one point for the guesser and one for the artist, none when it failed')
  await shot(a, `89-doodle-${mode}-end`); await shot(b, `90-doodle-${mode}-end-es`)
  await d.restart(ps); const starter = (await Promise.all(ps.map(p => p.locator('.start:visible').count()))).indexOf(1)
  await ps[starter].click('.start'); await until(async () => (await each(kept)).every(k => k.s.g > s.g), 'another game'); check(true, 'the settings are offered again, and another game starts for all')
}

try {
  for (const [i, name] of NAMES.entries()) {
    const c = await br.newContext({ viewport: i === 1 ? { width: 375, height: 620 } : { width: 390, height: 780 }, deviceScaleFactor: 2, colorScheme: i === 1 ? 'dark' : 'light' })
    if (relayed) await c.addInitScript(() => { delete window.RTCPeerConnection })
    await d.setup(c, { name, lang: i === 1 ? 'es' : 'en', relays: [`ws://127.0.0.1:${relay}`], stun: [`stun:127.0.0.1:${stun}`] })
    const p = await c.newPage(); p.on('pageerror', e => errors.push(`${name}: ${e}`)); await p.goto(url); ps.push(p)
    if (!i) continue
    await d.home(ps[0]); const link = await d.invite(ps[0]); await p.goto('about:blank'); await p.goto(link); await p.click('.btn.primary'); await p.waitForSelector('.composer')
  }
  await (mode === 'solo' ? solo() : match())
  check(!errors.length, 'no page errors ' + errors.join(' | ')); console.log(`PASS doodle ${mode}`)
} catch (e) {
  console.log(`FAILED doodle ${mode}: ` + e.message.split('\n')[0] + ' ' + errors.join(' | ')); await each((p, i) => p.screenshot({ path: `.lab/shots/fail-d${mode}-${i}.png` }).catch(() => {})); process.exitCode = 1
}
await br.close(); process.exit()
