// Two real Chromes on this computer. The second one's camera sees a screenshot of the first one's screen.
//   node lab/e2e.mjs            local relay
//   node lab/e2e.mjs --public   the real public relays and STUN servers
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
import { startRelay, startStun, startWeb } from './infra.mjs'
import { loadDefaults } from './defaults.mjs'

const pub = process.argv.includes('--public')
const shots = path.resolve('.lab/shots'); fs.mkdirSync(shots, { recursive: true })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tincan-'))
const port = pub ? 5301 : 5300, url = `http://localhost:${port}/`
await startWeb('dist', port)
let net
if (pub) net = loadDefaults()
else { await startRelay(7448, '127.0.0.1'); await startStun(3488); net = { relays: ['ws://localhost:7448'], stun: ['stun:127.0.0.1:3488'] } }
const t0 = Date.now(), log = m => console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${m}`)
const check = (ok, what) => { log((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) throw new Error(what) }
const errors = []
const phone = { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
async function open(name, lang, scheme, args = []) {
  const c = await chromium.launchPersistentContext(path.join(tmp, name), { channel: 'chrome', headless: true, colorScheme: scheme, permissions: ['camera'], args, ...phone })
  await d.setup(c, { name, lang, ...net })
  const p = c.pages()[0]; p.on('pageerror', e => errors.push(String(e))); p.on('console', m => m.type() === 'error' && errors.push(m.text()))
  await p.goto(url); return [c, p]
}
const shot = async (p, n) => { if (pub) return; await p.screenshot({ path: `${shots}/${n}.png` }); const wide = await d.tooWide(p); if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`) }
const contexts = []
try {
  const [ca, a] = await open('Ana', 'en', 'light'); contexts.push(ca)
  await shot(a, '1-home-empty')
  await a.click('.actions .btn.primary'); await a.waitForSelector('.qr svg'); await a.waitForTimeout(300)
  const screen = path.join(tmp, 'screen.png'), film = path.join(tmp, 'camera.y4m')
  await a.screenshot({ path: screen }); await shot(a, '2-code')
  // A person's aim: the screen fills part of the view, slightly rotated and blurred.
  execFileSync('ffmpeg', ['-loglevel', 'error', '-loop', '1', '-i', screen, '-t', '1', '-r', '10', '-vf', 'scale=-2:660,pad=1280:720:(ow-iw)/2:(oh-ih)/2:gray,rotate=0.07:c=gray,gblur=sigma=0.7,format=yuv420p', film])
  const [cb, b] = await open('Beto', 'es', 'dark', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${film}`]); contexts.push(cb)
  await b.click('.actions .btn:not(.primary)')
  await Promise.all([a.waitForSelector('.composer'), b.waitForSelector('.composer')])
  log('ok    B scanned the code off A\'s screen with its camera')
  await Promise.all([d.waitRoute(a, 'direct', 30000), d.waitRoute(b, 'direct', 30000)]); log('ok    direct line')
  const nasty = '<img src=x onerror="window.__pwned=1"> ¿ñandú? 日本語'
  await d.say(a, 'Can you hear me?'); await d.waitHeard(b, 1); await d.say(b, 'Perfecto, y sin servidor en el medio'); await d.say(b, nasty)
  await d.waitHeard(a, 2); await d.waitDelivered(a); await d.waitDelivered(b)
  check((await d.heard(a))[1] === nasty && !await a.evaluate(() => window.__pwned), 'odd text arrives intact and is never run as HTML')
  await a.waitForTimeout(150); await shot(a, '3-chat'); await shot(b, '4-chat-dark-es')
  const long = 'x'.repeat(4000); await d.say(a, long); await d.waitHeard(b, 2)
  check((await d.heard(b))[1].length === 4000, 'the longest message arrives whole')
  const da = await d.details(a), db = await d.details(b); log(JSON.stringify(da))
  check(da['Safety code'] === db['Código de seguridad'], 'both show the same safety code')
  await d.say(a, 'That was a long one. Short again.'); await d.waitHeard(b, 3)
  await a.click('.peer'); await shot(a, '5-details'); await a.click('dialog .icon-btn')
  await b.click('.bar .back'); await b.waitForSelector('.contact'); await shot(b, '6-home-dark-es')
  await b.click('.bar .settings'); await shot(b, '7-settings-es'); await b.click('dialog .icon-btn'); await b.click('.contact')
  await d.openGame(a, 'pong'); await a.waitForTimeout(400); await shot(a, '10-pong-waiting')
  await b.waitForSelector('.invite:not([hidden])'); await shot(b, '11-pong-invite-es'); await b.click('.invite')
  const court = await a.locator('.court').boundingBox()
  const wiggle = async (ms) => { for (const end = Date.now() + ms; Date.now() < end;) { const x = court.x + court.width * (0.5 + 0.35 * Math.sin(Date.now() / 220)); await a.mouse.move(x, court.y + court.height * 0.9) } }
  await wiggle(2600); await Promise.all([shot(a, '12-pong'), shot(b, '13-pong-dark-es')])
  await Promise.all([d.waitPoints(a, 2), d.waitPoints(b, 2)]); await a.waitForTimeout(300)
  const [ga, gb] = [await d.readPong(a), await d.readPong(b)]
  check(ga.score[0] === gb.score[1] && ga.score[1] === gb.score[0], `Pong: both phones agree on the score (${ga.score.join(' : ')}), ${ga.rtt} ms`)
  await Promise.all([a, b].map(p => p.waitForSelector('.end[open]', { timeout: 60000 }))); await a.waitForTimeout(250); await shot(a, '14-pong-over')
  const pongWon = (await d.readPong(a)).score[0] === 7; check(await d.mayRestart(a) === pongWon && await d.mayRestart(b) === !pongWon, 'Pong: only the winner can start again')
  await d.restart([a, b])
  await a.waitForFunction(() => document.querySelector('.score').textContent === '0 : 0'); log('ok    Pong: rematch starts for both')
  await a.click('.bar .back'); await b.waitForFunction(() => /Esperando/.test(document.querySelector('.note').textContent)); await b.click('.bar .back')
  await d.say(a, 'good game'); await d.waitHeard(b, 4); log('ok    Pong: leaving returns to the chat')
  check(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing overflows sideways')

  const second = await cb.newPage(); await second.goto(url); await second.waitForSelector('h2')
  check(await second.locator('h2').textContent() === 'Tincan está abierto en otra pestaña', 'a second tab does not take the line'); await second.close()

  // A page that is closing keeps the lock a moment longer. Another page plays that part here.
  await b.goto('about:blank'); const closing = await cb.newPage(); await closing.goto(url + 'manifest.webmanifest')
  await closing.evaluate(() => new Promise(held => { void navigator.locks.request('tincan', () => { held(); return new Promise(ok => setTimeout(ok, 700)) }) }))
  await b.goto(url); await b.waitForSelector('.contact, .center h2'); check(await b.locator('.contact').count() > 0, 'opening while the last page is still closing works'); await closing.close()
  await b.reload(); await b.click('.contact'); await b.waitForFunction(() => document.querySelectorAll('.msg').length === 6)
  await d.waitRoute(b, 'direct', 30000); await d.waitRoute(a, 'direct', 30000)
  await d.say(a, 'back?'); await d.waitHeard(b, 5); log('ok    history and direct line return after a reload')

  if (!pub) {
    // One visit must be enough: nothing is loaded again before going offline.
    await b.evaluate(() => navigator.serviceWorker.ready); await cb.setOffline(true); await b.reload(); await b.click('.contact'); await b.waitForSelector('.msg'); log('ok    opens with no network at all'); await shot(b, '8-offline-es')
    await cb.setOffline(false)
  }
  const real = errors.filter(e => !/WebSocket|ERR_INTERNET|Failed to load resource/.test(e))
  check(!real.length, 'no page errors' + (real.length ? ': ' + real.join(' | ') : ''))
  console.log('PASS ' + (pub ? 'public' : 'local'))
} catch (e) { console.log('FAILED ' + e.message.split('\n')[0]); for (const [i, c] of contexts.entries()) await c.pages()[0].screenshot({ path: `${shots}/fail-${i}.png` }).catch(() => {}); process.exitCode = 1 }
finally { await Promise.all(contexts.map(c => c.close())); fs.rmSync(tmp, { recursive: true, force: true }); process.exit() }
