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
  await page.evaluate(() => { navigator.clipboard.writeText = async s => { window.__link = s } })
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
export const route = page => page.$eval('.peer .line', e => e.classList[1])
export async function details(page) {
  await page.click('.peer')
  const d = await page.$$eval('dialog dt', els => Object.fromEntries(els.map(e => [e.textContent, e.nextElementSibling.textContent])))
  await page.click('dialog .icon-btn')
  return d
}
