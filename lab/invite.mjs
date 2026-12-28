// People who have never met join a group with its code, in Chrome on this computer.   node lab/invite.mjs
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
import { startRelay, startStun, startWeb } from './infra.mjs'

fs.mkdirSync('.lab/shots', { recursive: true })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tincan-')), url = 'http://localhost:5395/', t0 = Date.now(), errors = [], contexts = []
await startRelay(7495, '127.0.0.1')
await startStun(3595)
await startWeb('dist', 5395)
const check = (ok, what) => {
  console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${ok ? 'ok    ' : 'FAIL  '}${what}`)
  if (!ok) throw new Error(what)
}
const shot = async (p, n) => {
  await p.screenshot({ path: `.lab/shots/${n}.png` })
  const wide = await d.tooWide(p)
  if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`)
}
/** Someone new: no name, no contacts. */
const fresh = async (who, lang, args = []) => {
  const c = await chromium.launchPersistentContext(path.join(tmp, who), { channel: 'chrome', headless: true, viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, colorScheme: lang === 'es' ? 'dark' : 'light', permissions: ['camera'], args })
  contexts.push(c)
  await d.setup(c, { name: '', lang, relays: ['ws://127.0.0.1:7495'], stun: ['stun:127.0.0.1:3595'] })
  const p = c.pages()[0]
  p.on('pageerror', e => errors.push(`${who}: ${e}`))
  await p.goto(url)
  return p
}
try {
  const a = await fresh('Ana', 'en')
  await a.click('.new-group')
  await a.fill('.form .field:nth-of-type(1) input', 'Asado')
  await a.fill('.form input[name=name]', 'Ana')
  await shot(a, '90-new-group-alone')
  await a.click('.form .btn')
  await a.waitForSelector('.qr svg')
  await a.waitForTimeout(300)
  await shot(a, '91-group-code')
  await a.evaluate(() => { window.__link = null; navigator.clipboard.writeText = async s => { window.__link = s } })
  await a.click('.btn.quiet')
  const link = await a.waitForFunction(() => window.__link).then(h => h.jsonValue())

  // Beto points his camera at Ana's screen.
  const screen = path.join(tmp, 's.png'), film = path.join(tmp, 'c.y4m')
  await a.screenshot({ path: screen })
  execFileSync('ffmpeg', ['-loglevel', 'error', '-loop', '1', '-i', screen, '-t', '1', '-r', '10', '-vf', 'scale=-2:660,pad=1280:720:(ow-iw)/2:(oh-ih)/2:gray,format=yuv420p', film])
  const b = await fresh('Beto', 'es', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${film}`])
  await b.click('.actions .btn:not(.primary)')
  await b.waitForFunction(() => /Entrar a este grupo/.test(document.body.textContent), null, { timeout: 20000 })
  await b.fill('input[name=name]', 'Beto')
  await shot(b, '92-join-group-es')
  await b.click('.joining .btn.primary')
  await b.waitForSelector('.composer', { timeout: 20000 })
  check(await b.textContent('.peer strong') === 'Asado', 'Beto scans the code with his camera and lands in the group')
  await a.waitForFunction(() => /2 of 6 in: Beto/.test(document.querySelector('.wait').textContent))
  check(true, 'Ana, still showing the code, sees who came in')

  // Ana leaves; Caro opens the link, gives up waiting and closes the app; Ana returns; then Caro does.
  await a.goto('about:blank')
  const c = await fresh('Caro', 'en')
  await c.goto('about:blank')
  await c.goto(link)
  await c.fill('input[name=name]', 'Caro')
  await c.click('.joining .btn.primary')
  await c.waitForFunction(() => /not connected right now/.test(document.body.textContent), null, { timeout: 15000 })
  await shot(c, '93-waiting')
  await c.click('.bar .back')
  await c.waitForSelector('.contact')
  check(/Waiting to be let in/.test(await c.textContent('.contact')), 'while Ana is away, the request waits and shows at home')
  await c.goto('about:blank')
  await a.goto(url)
  await a.waitForTimeout(3000)
  await a.goto('about:blank')
  await c.goto(url)
  await c.waitForFunction(() => /Asado/.test(document.querySelector('.contact')?.textContent ?? ''), null, { timeout: 15000 })
  check(true, 'Caro is in, though she and Ana were never online together')
  await a.goto(url)
  await d.openGroup(a); await d.openGroup(b); await d.openGroup(c)
  await Promise.all([a, b, c].map(p => d.waitAll(p, 3)))
  await Promise.all([a, b, c].map(p => d.waitRoute(p, 'direct', 40000)))
  check(true, 'all three are connected directly to each other')
  await d.say(c, 'Hi everyone'); await d.waitHeard(a, 1); await d.waitHeard(b, 1)
  await b.click('.peer')
  await shot(b, '94-members-write-es')
  const codes = await b.$$eval('.members li', l => l.map(x => x.textContent))
  await b.click('.members li:has-text("Caro") .write')
  await b.waitForFunction(() => document.querySelector('.peer strong')?.textContent === 'Caro')
  await d.waitRoute(b, 'direct', 30000)
  await d.say(b, 'Hola, solo a vos')
  await d.home(c)
  await c.waitForFunction(() => [...document.querySelectorAll('.contact')].some(x => /Beto/.test(x.textContent) && x.querySelector('.unread')), null, { timeout: 15000 })
  check(!(await d.heard(a)).some(x => /solo a vos/.test(x)), `Beto writes to Caro alone (${codes.length} in the list)`)
  await a.click('.peer'); await shot(a, '95-members-creator'); await a.click('dialog .btn.primary'); await a.waitForSelector('.qr svg')
  const again = await a.evaluate(() => { window.__link = null; navigator.clipboard.writeText = async s => { window.__link = s }; document.querySelectorAll('.btn.quiet')[0].click(); return new Promise(r => setTimeout(() => r(window.__link), 100)) })
  check(again === link, 'the code stays the same while it is valid')
  await a.click('.btn.quiet >> nth=1'); await a.waitForSelector('.composer')
  const e = await fresh('Eva', 'en'); await e.goto('about:blank'); await e.goto(link); await e.fill('input[name=name]', 'Eva'); await e.click('.joining .btn.primary'); await e.waitForTimeout(4000)
  check(await e.locator('.composer').count() === 0 && /3 of 3/.test(await a.textContent('.peer small')), 'turned off, it lets nobody in')
  check(!errors.length, 'no page errors ' + errors.join(' | '))
  console.log('PASS invite')
} catch (e) {
  console.log('FAILED invite: ' + e.message.split('\n')[0] + ' ' + errors.join(' | '))
  await Promise.all(contexts.map((c, i) => c.pages()[0].screenshot({ path: `.lab/shots/fail-i${i}.png` }).catch(() => {})))
  process.exitCode = 1
}
await Promise.all(contexts.map(c => c.close()))
fs.rmSync(tmp, { recursive: true, force: true })
process.exit()
