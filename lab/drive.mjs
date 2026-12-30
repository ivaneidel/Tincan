// Drives the real interface, the way a person would. Shared by the browser and carrier tests.
export const setup = (context, { name, relays, stun, lang = 'en' }) => context.addInitScript(o => {
  if (location.protocol === 'about:' || localStorage.getItem('tincan.net')) return
  localStorage.setItem('tincan.net', JSON.stringify({ relays: o.relays, stun: o.stun }))
  localStorage.setItem('tincan.name', o.name); localStorage.setItem('tincan.lang', o.lang)
}, { name, relays, stun, lang })

/** Shows the code and returns the link it carries. */
export async function invite(page) {
  await page.click('.actions .btn.primary')
  await page.waitForSelector('.qr svg')
  await page.evaluate(() => { window.__link = null; navigator.clipboard.writeText = async s => { window.__link = s } })
  await page.click('.btn.quiet')
  return page.waitForFunction(() => window.__link).then(h => h.jsonValue())
}
export async function say(page, text) {
  await page.fill('.composer textarea', text)
  await page.press('.composer textarea', 'Enter')
}
export const heard = page => page.$$eval('.msg.in p', els => els.map(e => e.textContent))
export const marks = page => page.$$eval('.msg.out .mark', els => els.map(e => e.dataset.mark))
export const waitHeard = (page, n, timeout = 20000) => page.waitForFunction(k => document.querySelectorAll('.msg.in').length >= k, n, { timeout })
export const waitDelivered = (page, timeout = 20000) => page.waitForFunction(() => {
  const m = [...document.querySelectorAll('.msg.out .mark')]; return m.length && m.every(x => x.dataset.mark === 'delivered')
}, null, { timeout })
export const waitRoute = (page, route, timeout = 20000) => page.waitForSelector(`.peer .line.${route}`, { timeout })
export async function openGame(page, key) { await page.click('.chat .bar > .icon-btn:last-child'); await page.click(`[data-game=${key}]`) }
export const readPong = page => page.evaluate(() => {
  const n = [...document.querySelectorAll('.nums b')].map(b => parseFloat(b.textContent))
  return { score: document.querySelector('.score').textContent.split(' : ').map(Number), rtt: n[0], jitter: n[1], loss: n[2], note: document.querySelector('.note').textContent }
})
/** Waits until both players' numbers are up and some points were played. */
export const waitPoints = (page, n, timeout = 40000) => page.waitForFunction(k => { const s = document.querySelector('.score').textContent.split(' : ').map(Number); return s[0] + s[1] >= k }, n, { timeout })
export const route = page => page.$eval('.peer .line', e => e.classList[1])
export async function details(page) {
  await page.click('.peer')
  const d = await page.$$eval('dialog dt', els => Object.fromEntries(els.map(e => [e.textContent, e.nextElementSibling.textContent])))
  await page.click('dialog .icon-btn')
  return d
}
/** Plays Generala through its buttons: takes any scoring row, crosses out when it must. */
export const botGenerala = (page, every = 60) => page.evaluate(ms => {
  clearInterval(window.__bot)
  window.__bot = setInterval(() => {
    if (!document.querySelector('.turn.mine')) return
    const pick = document.querySelector('.cat.open') ?? document.querySelector('.cat.zero'), go = document.querySelector('.go'), die = document.querySelectorAll('.die.held').length < 4 && document.querySelector('.die:not(:disabled):not(.held)')
    if (pick && Math.random() < 0.6) pick.click(); else if (die && Math.random() < 0.4) die.click(); else if (!go.disabled) go.click(); else pick?.click()
  }, ms)
}, every)
/** Taps the matching shape `ms` after it appears, with a real pointer event. */
export const botShapes = (page, ms) => page.evaluate(ms => {
  clearInterval(window.__bot); let seen = ''
  window.__bot = setInterval(() => {
    const want = document.querySelector('.target path')?.getAttribute('d')
    if (!want) { seen = ''; return }
    if (seen === want || document.querySelector('.cell.right')) return
    seen = want
    setTimeout(() => [...document.querySelectorAll('.cell')].find(c => c.querySelector('path')?.getAttribute('d') === want)?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })), ms)
  }, 10)
}, ms)
export const stopBot = page => page.evaluate(() => clearInterval(window.__bot))
export const card = page => page.evaluate(() => ({ rows: [...document.querySelectorAll('.cat[data-cat]')].map(r => [...r.querySelectorAll('.val')].map(v => (/^\d+$/.test(v.textContent) && !v.classList.contains('new') ? +v.textContent : null))), sum: [...document.querySelectorAll('.sum b')].map(b => +b.textContent), say: document.querySelector('.turn').textContent }))
export const waitFilled = (page, n, timeout = 40000) => page.waitForFunction(k => [...document.querySelectorAll('.cat[data-cat] .val')].filter(v => /^\d+$/.test(v.textContent) && !v.classList.contains('new')).length >= k, n, { timeout })
export const score = page => page.$eval('.score', e => e.textContent.split(' : ').map(Number))
export const leaveGame = page => page.click('.bar .back')

export async function home(page) { while (await page.$('.bar > .back')) { await page.click('.bar > .back'); await page.waitForTimeout(60) } }
export async function makeGroup(page, name) {
  await home(page); await page.click('.new-group'); await page.fill('.form input[type=text]', name)
  for (const box of await page.$$('.tick input')) await box.check()
  await page.click('.form .btn'); await page.waitForSelector('.composer')
}
export async function joinGroup(page) {
  await home(page); await page.click('.contact.group', { timeout: 30000 }); await page.click('.joining .btn.primary'); await page.waitForSelector('.composer')
}
export async function openGroup(page) { await home(page); await page.click('.contact.group'); await page.waitForSelector('.composer') }
/** Waits until everyone is listed as present, e.g. "4 of 4". */
export const waitAll = (page, n, of = n, timeout = 40000) => page.waitForFunction(([n, of]) => (document.querySelector('.peer small')?.textContent.match(/\d+/g) ?? []).join() === `${n},${of}`, [n, of], { timeout })
export async function members(page) {
  await page.click('.peer')
  const m = await page.$$eval('.members li', els => els.map(e => ({ name: e.querySelector('strong').textContent, about: e.querySelector('small').textContent, code: e.querySelector('.code').textContent })))
  await page.click('dialog .bar .icon-btn'); return m
}
export const chips = page => page.$$eval('.chips li', els => Object.fromEntries(els.map(e => [e.querySelector('span').textContent, +e.querySelector('b').textContent])))
export const waitText = (page, sel, text, timeout = 30000) => page.waitForFunction(([s, x]) => document.querySelector(s)?.textContent.includes(x), [sel, text], { timeout }).then(() => null)
export const go = page => page.click('.go:not(:disabled)')
/** Names anything wider than its place, also inside scrolling areas, where the page itself looks fine. */
export const tooWide = page => page.evaluate(() => [...document.querySelectorAll('.screen, .screen *, dialog, dialog *')]
  .filter(e => { const o = getComputedStyle(e).overflowX, r = e.getBoundingClientRect(); return !e.closest('svg') && r.width > 0 && (r.right > innerWidth + 1 || r.left < -1 || ((o === 'auto' || o === 'scroll') && e.scrollWidth > e.clientWidth + 1)) })
  .map(e => `${e.tagName.toLowerCase()}.${e.className} "${e.textContent.trim().slice(0, 30)}"`).slice(0, 5))
/** The number a die is really showing: the face under its centre, whatever the state says. */
export const facing = page => page.$$eval('.die', els => els.map(e => { const r = e.getBoundingClientRect(); return +(document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).map(x => x.closest('.face')).find(Boolean)?.dataset.face ?? 0) }))
/** In the result box: is "play again" offered here? */
export const mayRestart = page => page.$eval('.end .btn.primary', b => !b.hidden && !b.disabled)
export async function restart(pages) { for (const p of pages) if (await mayRestart(p)) { await p.click('.end .btn.primary'); return p } throw new Error('nobody can start another game') }

/** One player asks to end the match; `answer` is what the others press: 'yes' or 'keep'. */
export async function askEnd(page) { await page.click('.end-match:not([hidden])'); await page.click('dialog .danger'); await page.waitForSelector('.vote .keep:not([hidden])') }
export async function answerEnd(page, answer) { await page.waitForSelector('.vote .yes:not([hidden])', { timeout: 15000 }); await page.click(`.vote .${answer}`) }

/** Plays Truco through its buttons, without much thought. `calm` keeps the calls rare. */
export const botTruco = (page, every = 90, calm = 0.12) => page.evaluate(([ms, calm]) => {
  clearInterval(window.__bot)
  const get = a => document.querySelector(`.calls [data-act=${a}]:not(:disabled)`), any = l => l[Math.floor(Math.random() * l.length)]
  window.__bot = setInterval(() => {
    const go = get('deal') ?? get('stand')
    if (go) return go.click()
    if (get('claim')) { const no = get('buenas'); return (no && Math.random() < 0.5 ? no : any([...document.querySelectorAll('[data-act=claim]')])).click() }
    if (get('quiero')) return (Math.random() < calm ? get('truco') ?? get('quiero') : Math.random() < 0.6 ? get('quiero') : get('no')).click()
    if (Math.random() < calm) { const c = any(['truco', 'envido', 'real'].map(get).filter(Boolean)); if (c) return c.click() }
    ;(document.querySelector('.mano .up') ?? any([...document.querySelectorAll('.mano .naipe:not(.still)')]))?.click()
  }, ms)
}, [every, calm])
/** What this phone knows: the shared state, its own cards, and the whole deal if it dealt. */
export const truco = page => page.evaluate(() => {
  const key = Object.keys(localStorage).find(k => k.startsWith('tincan.game.truco.')), kept = key && JSON.parse(localStorage.getItem(key))
  return kept && { ...kept, shown: [...document.querySelectorAll('.mano .naipe')].map(e => +e.dataset.card) }
})
export const trucoTotal = (page, n, timeout = 60000) => page.waitForFunction(n => [...document.querySelectorAll('.tally b')].reduce((s, b) => s + +b.textContent, 0) >= n, n, { timeout }).then(() => null)
