// Push to talk with three phones in Chrome. Its fake microphone beeps, and the sound arriving is measured.
//   node lab/voice.mjs                 three phones in a group
//   node lab/voice.mjs <old build>     this build with an older one: everything but voice must still work
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
import { startRelay, startStun, startWeb } from './infra.mjs'

fs.mkdirSync('.lab/shots', { recursive: true })
const old = process.argv[2], base = old ? 5390 : 5380
await startRelay(base + 2100, '127.0.0.1')
await startStun(base - 1800)
await startWeb('dist', base)
if (old) await startWeb(old, base + 1)
const t0 = Date.now(), errors = [], ps = []
const check = (ok, what) => {
  console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${ok ? 'ok    ' : 'FAIL  '}${what}`)
  if (!ok) throw new Error(what)
}
const br = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const each = fn => Promise.all(ps.map(fn))
/** Sound received so far, and whether this phone would play it. */
const ear = p => p.evaluate(async () => {
  let energy = 0
  for (const pc of window.__pcs) (await pc.getStats()).forEach(s => { if (s.type === 'inbound-rtp' && s.kind === 'audio') energy += s.totalAudioEnergy ?? 0 })
  return energy
})
const press = async p => { const b = await p.locator('.mic').boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down() }
const pill = p => p.evaluate(() => { const e = document.querySelector('.talk'); return e && !e.hidden ? e.textContent : '' })
const shot = async (p, n) => { await p.screenshot({ path: `.lab/shots/${n}.png` }); const wide = await d.tooWide(p); if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`) }
try {
  for (const [i, name] of (old ? ['Ana', 'Beto'] : ['Ana', 'Beto', 'Caro']).entries()) {
    const c = await br.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, colorScheme: i === 1 ? 'dark' : 'light' })
    await d.setup(c, { name, lang: 'en', relays: [`ws://127.0.0.1:${base + 2100}`], stun: [`stun:127.0.0.1:${base - 1800}`] })
    await c.addInitScript(() => { window.__pcs = []; const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); window.__pcs.push(this) } } })
    const p = await c.newPage(), url = `http://localhost:${old && i ? base + 1 : base}/`
    p.on('pageerror', e => errors.push(`${name}: ${e}`))
    await p.goto(url)
    ps.push(p)
    if (!i) continue
    await d.home(ps[0])
    const link = (await d.invite(ps[0])).replace(/^http:\/\/localhost:\d+\//, url)
    await p.goto('about:blank')
    await p.goto(link)
    await p.click('.btn.primary')
    await p.waitForSelector('.composer')
  }
  const [a, b, c] = ps
  if (old) {
    await each(p => d.waitRoute(p, 'direct', 30000))
    await d.say(a, 'hi'); await d.waitHeard(b, 1); await d.say(b, 'hi'); await d.waitHeard(a, 1)
    check(true, 'a new and an old version connect directly and chat')
    await a.waitForTimeout(400)
    check(await a.getAttribute('.mic', 'data-state') === 'off', 'the button shows that the old one cannot hear')
    await press(a); await a.waitForTimeout(300); check(/latest version/.test(await pill(a)), `and says so: "${await pill(a)}"`); await a.mouse.up()
    await a.reload(); await a.click('.contact'); await d.waitRoute(a, 'direct', 30000); check(true, 'they connect again after a reload')
  } else {
    await d.makeGroup(a, 'Asado')
    await Promise.all([b, c].map(p => d.joinGroup(p)))
    await each(p => d.waitAll(p, 3)); await each(p => d.waitRoute(p, 'direct', 40000)); await a.waitForTimeout(500)
    const quiet = await each(ear); await a.waitForTimeout(1200); const still = await each(ear)
    check(still.every((x, i) => x - quiet[i] < 1e-6), 'silence while nobody presses')
    await press(a); await a.waitForTimeout(3000)
    check(/You are talking/.test(await pill(a)) && /Ana is talking/.test(await pill(b)) && /Ana is talking/.test(await pill(c)), `everyone sees who talks: "${await pill(b)}"`)
    const loud = await each(ear)
    check(loud[1] - still[1] > 1e-4 && loud[2] - still[2] > 1e-4, `both others receive sound (${(loud[1] - still[1]).toFixed(4)}, ${(loud[2] - still[2]).toFixed(4)})`)
    check(loud[0] - still[0] < 1e-6, 'and nothing comes back')
    await shot(a, '80-talking'); await shot(b, '81-hearing')
    await a.mouse.up(); await a.waitForTimeout(700); const after = await each(ear); await a.waitForTimeout(1500); const end = await each(ear)
    check(end[1] - after[1] < 1e-5 && end[2] - after[2] < 1e-5 && !await pill(b), 'letting go ends it')

    await d.openGame(a, 'generala'); await b.waitForSelector('.invite:not([hidden])'); await b.click('.invite')
    await a.waitForTimeout(500); const g0 = await each(ear); await press(a); await a.waitForTimeout(2500); const g1 = await each(ear)
    check(g1[1] - g0[1] > 1e-4 && g1[2] - g0[2] > 1e-4, 'in a game too, heard by the one playing and the one in the chat'); await shot(a, '82-talking-game')
    // The page is left in the middle of a sentence.
    await a.evaluate(() => document.querySelector('.bar .back').click()); await a.waitForTimeout(700); const l0 = await each(ear); await a.waitForTimeout(1500); const l1 = await each(ear)
    check(l1[1] - l0[1] < 1e-5, 'leaving the screen stops the voice'); await a.mouse.up()
    await d.home(c); await d.home(a); await d.openGroup(a); await press(a); await a.waitForTimeout(1200)
    check(!/Ana is talking/.test(await pill(c)), 'someone on another screen is not disturbed'); await a.mouse.up()
  }
  const look = await a.evaluate(() => ({ text: getComputedStyle(document.querySelector('.bar')).userSelect, input: getComputedStyle(document.querySelector('.composer textarea')).userSelect, touch: getComputedStyle(document.body).touchAction, all: [...document.querySelectorAll('main *')].every(e => ['none', 'text'].includes(getComputedStyle(e).userSelect)), zoom: document.querySelector('meta[name=viewport]').content.includes('user-scalable=no') }))
  check(look.text === 'none' && look.input === 'text' && look.all, 'nothing can be selected except what one types')
  check(look.touch === 'pan-x pan-y' && look.zoom, 'no pinch to zoom')
  check(!errors.length, 'no page errors ' + errors.join(' | '))
  console.log('PASS voice' + (old ? ' with an old version' : ''))
} catch (e) {
  console.log('FAILED voice: ' + e.message.split('\n')[0] + ' ' + errors.join(' | '))
  await each((p, i) => p.screenshot({ path: `.lab/shots/fail-v${i}.png` }).catch(() => {}))
  process.exitCode = 1
}
await br.close()
process.exit()
