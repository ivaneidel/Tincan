// node lab/live.mjs <url>   Checks a deployed copy: installable, works offline after one visit, pairs by camera,
// and chats through the public relays. Run it sparingly.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
const url = process.argv[2], tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tincan-')), errors = [], contexts = []
const check = (ok, what) => { console.log(`  ${ok ? 'ok    ' : 'FAIL  '}${what}`); if (!ok) throw new Error(what) }
const open = async (name, args = []) => {
  const c = await chromium.launchPersistentContext(path.join(tmp, name), { channel: 'chrome', headless: true, viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, permissions: ['camera'], args }); contexts.push(c)
  const p = c.pages()[0]; p.on('pageerror', e => errors.push(String(e))); p.on('response', r => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`)); p.on('requestfailed', r => r.url().startsWith('http') && errors.push('failed ' + r.url()))
  await p.goto(url); await p.fill('input[name=name]', name); return [c, p]
}
try {
  const [ca, a] = await open('Ana'), cdp = await ca.newCDPSession(a)
  const m = await cdp.send('Page.getAppManifest'); check(!m.errors.length && JSON.parse(m.data).name === 'Tincan', 'the manifest is valid')
  await a.evaluate(() => navigator.serviceWorker.ready)
  const why = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map(e => e.errorId).filter(e => e !== 'in-incognito'); check(!why.length, 'the browser would install it ' + why.join())
  const known = errors.length; await ca.setOffline(true); await a.reload(); await a.waitForSelector('.actions'); check(await a.inputValue('input[name=name]') === 'Ana', 'opens offline after a single visit'); await ca.setOffline(false); errors.splice(known); await a.reload()
  await a.click('.actions .btn.primary'); await a.waitForSelector('.qr svg'); await a.waitForFunction(() => /Waiting|Esperando/.test(document.querySelector('.wait').textContent), null, { timeout: 15000 })
  const screen = path.join(tmp, 's.png'), film = path.join(tmp, 'c.y4m'); await a.screenshot({ path: screen })
  execFileSync('ffmpeg', ['-loglevel', 'error', '-loop', '1', '-i', screen, '-t', '1', '-r', '10', '-vf', 'scale=-2:660,pad=1280:720:(ow-iw)/2:(oh-ih)/2:gray,format=yuv420p', film])
  const [, b] = await open('Beto', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${film}`])
  await b.click('.actions .btn:not(.primary)'); await Promise.all([a, b].map(p => p.waitForSelector('.composer', { timeout: 30000 }))); check(true, 'pairs by live camera')
  await Promise.all([a, b].map(p => d.waitRoute(p, 'direct', 40000))); await d.say(a, 'hello'); await d.waitHeard(b, 1); await d.waitDelivered(a); check(true, 'direct line and a delivered message')
  check(!errors.length, 'no errors or missing files ' + errors.join(' | ')); console.log('PASS live')
} catch (e) { console.log('FAILED ' + e.message.split('\n')[0]); process.exitCode = 1 }
await Promise.all(contexts.map(c => c.close())); fs.rmSync(tmp, { recursive: true, force: true }); process.exit()
