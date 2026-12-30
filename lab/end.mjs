// Ending a match early, when everyone agrees, through the real buttons.   node lab/end.mjs [2|3|relay]
import fs from 'node:fs'
import { chromium } from 'playwright-core'
import * as d from './drive.mjs'
import { startRelay, startStun, startWeb } from './infra.mjs'

fs.mkdirSync('.lab/shots', { recursive: true })
const mode = process.argv[2] ?? '2', at = ['2', '3', 'relay'].indexOf(mode), size = mode === '3' ? 3 : 2, relayed = mode === 'relay'
const url = `http://localhost:${5380 + at}/`, relay = 7480 + at, stun = 3520 + at, t0 = Date.now(), errors = [], ps = [], NAMES = ['Ana', 'Beto', 'Caro'].slice(0, size)
await startRelay(relay, '127.0.0.1'); await startStun(stun); await startWeb('dist', 5380 + at)
const check = (ok, what) => { console.log(`  ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${ok ? 'ok    ' : 'FAIL  '}${what}`); if (!ok) throw new Error(what) }
const br = await chromium.launch({ channel: 'chrome' }), each = fn => Promise.all(ps.map(fn))
const shot = async (p, n) => { await p.screenshot({ path: `.lab/shots/${n}.png` }); const wide = await d.tooWide(p); if (wide.length) throw new Error(`${n} is too wide: ${wide.join(', ')}`) }
const number = (p, key) => p.evaluate(k => { const name = Object.keys(localStorage).find(x => x.startsWith(`tincan.game.${k}.`)), s = JSON.parse(localStorage.getItem(name)); return (s.s ?? s).g }, key)
const playing = (p, key, above) => p.waitForFunction(([k, above]) => { const name = Object.keys(localStorage).find(x => x.startsWith(`tincan.game.${k}.`)), s = name && JSON.parse(localStorage.getItem(name)); return s && (s.s ?? s).g > above }, [key, above], { timeout: 30000 })
const START = { generala: '.go:not(:disabled)', shapes: '.ask .btn:not([hidden])', doodle: '.start:not(:disabled)' }
const enter = async (key, above = 0) => {
  await d.openGame(ps[0], key)
  await Promise.all(ps.slice(1).map(async p => { await p.waitForSelector('.invite:not([hidden])', { timeout: 20000 }); await p.click('.invite') }))
  if (size > 2 || key === 'doodle') {
    if (size > 2) await d.waitText(ps[0], key === 'shapes' ? '.note' : key === 'doodle' ? '.say' : '.turn', 'Caro')
    if (size > 2) await d.waitText(ps[0], key === 'shapes' ? '.note' : key === 'doodle' ? '.say' : '.turn', 'Beto')
    await ps[0].click(START[key])
  }
  if (key !== 'pong') await each(p => playing(p, key, above))
  await each(p => p.waitForSelector('.end-match:not([hidden])', { timeout: 30000 }))
}
try {
  for (const [i, name] of NAMES.entries()) {
    const c = await br.newContext({ viewport: i === 1 ? { width: 360, height: 620 } : { width: 390, height: 780 }, deviceScaleFactor: 2, colorScheme: i === 1 ? 'dark' : 'light' })
    if (relayed) await c.addInitScript(() => { delete window.RTCPeerConnection })
    await d.setup(c, { name, lang: i === 1 ? 'es' : 'en', relays: [`ws://127.0.0.1:${relay}`], stun: [`stun:127.0.0.1:${stun}`] })
    const p = await c.newPage(); p.on('pageerror', e => errors.push(`${name}: ${e}`)); await p.goto(url); ps.push(p)
    if (!i) continue
    await d.home(ps[0]); const link = await d.invite(ps[0]); await p.goto('about:blank'); await p.goto(link); await p.click('.btn.primary'); await p.waitForSelector('.composer')
  }
  const [a, b, c] = ps
  if (size > 2) { await d.makeGroup(a, 'Asado'); await Promise.all(ps.slice(1).map(p => d.joinGroup(p))); await each(p => d.waitAll(p, size)) }
  await each(p => d.waitRoute(p, relayed ? 'relay' : 'direct', 40000))
  const games = size > 2 ? ['generala', 'shapes', 'doodle'] : relayed ? ['generala'] : ['generala', 'shapes', 'truco', 'doodle', 'pong']
  for (const key of games) {
    await enter(key)
    const g = key === 'pong' ? 0 : await number(a, key)
    await shot(b, `100-end-${mode}-${key}-bar`)
    // Refused: nothing changes, and whoever asked is told.
    await d.askEnd(a); await b.waitForSelector('.vote .yes:not([hidden])', { timeout: 15000 })
    await Promise.all([shot(a, `101-end-${mode}-${key}-wait`), shot(b, `102-end-${mode}-${key}-asked`)])
    await d.answerEnd(b, 'keep'); await d.waitText(a, '.vote p', 'Beto wants to keep playing')
    check(key === 'pong' || (await each(p => number(p, key))).every(x => x === g), `${key}: one refusal keeps the match`)
    await a.waitForSelector('.end-match:not([hidden])')
    // Agreed: closed for everyone.
    await d.askEnd(b); await d.answerEnd(a, 'yes')
    if (c) { await a.waitForTimeout(1500); check((await number(a, key)) === g && !await a.$('.composer'), `${key}: two of three are not enough`); await d.answerEnd(c, 'yes') }
    await each(p => p.waitForSelector('.composer', { timeout: 15000 }))
    check(!(await each(p => p.$('.vote'))).some(Boolean), `${key}: all agreed, so it closes for everyone`)
    if (key === 'pong') continue
    check((await each(p => number(p, key))).every(x => x === 0), `${key}: nothing of it is left on any phone`)
    await a.waitForTimeout(500)
    await enter(key, g); const next = await each(p => number(p, key))
    check(next.every(x => x > g && x === next[0]), `${key}: the next one is a new match`)
    await each(p => d.leaveGame(p)); await each(p => p.waitForSelector('.composer')); await each(p => p.waitForSelector('.invite', { state: 'hidden', timeout: 30000 }))
  }
  check(!errors.length, 'no page errors ' + errors.join(' | ')); console.log(`PASS end ${mode}`)
} catch (e) {
  console.log(`FAILED end ${mode}: ` + e.message.split('\n')[0] + ' ' + errors.join(' | ')); await each((p, i) => p.screenshot({ path: `.lab/shots/fail-end${mode}-${i}.png` }).catch(() => {})); process.exitCode = 1
}
await br.close(); process.exit()
