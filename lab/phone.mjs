// One simulated phone: Chromium in its own network namespace, commanded over stdin so that
// no control network can carry chat traffic by accident.
import { createRequire } from 'node:module'
import readline from 'node:readline'
import * as drive from './drive.mjs'
import { startWeb } from './infra.mjs'
const { chromium } = createRequire(import.meta.url)('playwright-core')
const opts = JSON.parse(process.argv[2])
await startWeb('/work/dist', 8000)
const context = await chromium.launchPersistentContext('/tmp/' + opts.name, {
  executablePath: '/usr/bin/chromium', headless: true, viewport: { width: 390, height: 780 },
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
})
await drive.setup(context, opts)
const page = context.pages()[0] ?? await context.newPage()
const errors = []
page.on('pageerror', e => errors.push(String(e)))
await page.goto('http://localhost:8000/')
const reply = m => process.stdout.write('\u0001' + JSON.stringify(m) + '\n')
readline.createInterface({ input: process.stdin }).on('line', async l => {
  const { id, fn, args } = JSON.parse(l)
  try {
    const value = fn === 'goto' ? await page.goto(args[0]).then(() => null) : fn === 'errors' ? errors
      : fn === 'wait' ? await page.waitForSelector(args[0], { timeout: 20000 }).then(() => null)
      : fn === 'click' ? await page.click(args[0]) : await drive[fn](page, ...args)
    reply({ id, value: ['string', 'object', 'number'].includes(typeof value) && !value?.asElement ? value : null })
  } catch (e) { reply({ id, error: String(e.message).split('\n')[0] }) }
})
reply({ id: 0 })
