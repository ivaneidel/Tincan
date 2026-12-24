import { ArrowLeft, Camera, Check, CheckCheck, Clock, Copy, Gamepad2, QrCode, ScanLine, SendHorizontal, Settings, Trash2, X } from 'lucide'
import { renderSVG } from 'uqr'
import './style.css'
import { GAMES } from './games'
import { fill } from './games/screen'
import { loadNetConfig } from './net/config'
import { decodeInvite, encodeInvite, safetyCode, type Invite } from './net/crypto'
import { Link, MAX_TEXT, type LinkState } from './net/link'
import { hostInvite, joinInvite, type Paired } from './net/pairing'
import { RelayPool } from './net/relay'
import { Store, type Contact, type Message } from './net/store'
import { h, icon, iconButton, line } from './ui/dom'
import { applyPrefs, prefs, t, type Key, type Lang, type Theme } from './ui/i18n'
import { readPhoto, startScanner } from './ui/scanner'

const root = document.getElementById('app')!
const net = loadNetConfig()
let store: Store, pool: RelayPool
const links = new Map<string, Link>()
const states = new Map<string, LinkState>()
/** The open screen registers how to refresh itself and how to clean up. */
let update: (what: 'state' | 'messages', id?: string) => void = () => {}
let leave: () => void = () => {}

function show(screen: string, ...children: Node[]) {
  leave(); leave = () => {}; update = () => {}
  root.replaceChildren(h('main', { className: 'screen ' + screen }, ...children))
}
const nameOf = (c: Contact) => c.name || t('friend')
const offline: LinkState = { route: 'offline', trying: false, path: null, rtt: null }

// ── Links ───────────────────────────────────────────────────

function openLink(c: Contact) {
  const link = new Link(c, pool, store, net.stun, {
    state: s => { states.set(c.id, s); update('state', c.id) },
    message: () => update('messages', c.id),
    marks: () => update('messages', c.id),
    app: (channel, data) => gameData(c.id, channel, data),
  })
  links.set(c.id, link)
  link.start()
}

async function addPaired(p: Paired) {
  if (!links.has(p.id)) openLink(await store.addContact({ id: p.id, name: p.peerName, role: p.role, root: p.root }))
  void navigator.storage?.persist?.()
  await chat(p.id)
}

// ── Games ───────────────────────────────────────────────────

let game: { contact: string; key: string; receive(data: unknown): void } | null = null
const invites = new Map<string, { key: string; until: number }>()
const invitedTo = (id: string) => { const i = invites.get(id); return i && i.until > Date.now() ? i.key : null }
const invitation = (c: Contact, key: string) => fill(t('gameInvite'), nameOf(c), t(GAMES[key].title))
const saveKey = (key: string, id: string) => `tincan.game.${key}.${id}`

function gameData(id: string, key: string, data: unknown) {
  if (!GAMES[key]) return
  if (game?.contact === id && game.key === key) return game.receive(data)
  // Packets while we are elsewhere mean the other person has that game open.
  const before = invitedTo(id)
  if ((data as { bye?: unknown })?.bye) { if (invites.get(id)?.key === key) invites.delete(id) }
  else invites.set(id, { key, until: Date.now() + GAMES[key].linger })
  if (invitedTo(id) !== before) update('state', id)
  if (!before && invitedTo(id)) {
    const timer = setInterval(() => { if (!invitedTo(id)) { clearInterval(timer); update('state', id) } }, 500)
  }
}

function openGame(c: Contact, key: string) {
  const link = links.get(c.id)
  if (!link) return
  const invite = inviteBar(c)
  const view = GAMES[key].open({
    peer: nameOf(c), role: c.role, state: () => states.get(c.id) ?? offline,
    sendFast: d => link.sendFast(key, d), send: d => link.sendApp(key, d), leave: () => void chat(c.id),
    load: () => { try { return JSON.parse(localStorage.getItem(saveKey(key, c.id)) ?? 'null') } catch { return null } },
    save: s => { try { localStorage.setItem(saveKey(key, c.id), JSON.stringify(s)) } catch { /* full or blocked */ } },
  })
  show(key, view.el[0], invite.el, ...view.el.slice(1))
  game = { contact: c.id, key, receive: view.receive }
  if (invites.get(c.id)?.key === key) invites.delete(c.id)
  invite.refresh()
  update = (what, id) => { if (what === 'state' && id === c.id) invite.refresh() }
  leave = () => { game = null; view.stop() }
}

function inviteBar(c: Contact) {
  const el = h('button', { className: 'invite', type: 'button', hidden: true })
  return { el, refresh() {
    const key = invitedTo(c.id)
    el.hidden = !key
    if (!key) return
    el.onclick = () => openGame(c, key)
    el.replaceChildren(icon(GAMES[key].icon, 20), h('span', {}, invitation(c, key)), h('strong', {}, t('play')))
  } }
}

function pickGame(c: Contact) {
  const d = sheet(t('games'), h('div', { className: 'games' }, ...Object.entries(GAMES).map(([key, g]) => {
    const b = h('button', { type: 'button', onclick: () => { d.close(); openGame(c, key) } }, icon(g.icon, 26), h('span', {}, h('strong', {}, t(g.title)), h('small', {}, t(g.about))))
    b.dataset.game = key
    return b
  })))
}

function statusText(s: LinkState): string {
  if (!pool.connected && s.route !== 'direct') return t('noNetwork')
  if (s.route === 'direct') return t('direct') + (s.rtt === null ? '' : ` · ${s.rtt} ms`)
  if (s.route === 'relay' && s.trying) return t('trying')
  return t(s.route)
}

// ── Home ────────────────────────────────────────────────────

async function home() {
  history.replaceState(null, '', location.pathname + location.search)
  const list = h('ul', { className: 'contacts' })
  const actions = h('div', { className: 'actions' },
    h('button', { className: 'btn primary', type: 'button', onclick: showCode }, icon(QrCode), t('showCode')),
    h('button', { className: 'btn', type: 'button', onclick: () => scan() }, icon(ScanLine), t('scanCode')))
  const contacts = await store.contacts()
  show('home',
    h('header', { className: 'bar' }, h('h1', {}, 'Tincan'), iconButton(Settings, t('settings'), settings)),
    contacts.length ? list : h('section', { className: 'empty' }, line('direct', false),
      h('h2', {}, t('emptyTitle')), h('p', {}, t('emptyText')), nameField()),
    actions)
  const draw = async () => {
    const all = (await store.contacts()).sort((a, b) => b.lastAt - a.lastAt)
    list.replaceChildren(...all.map(c => {
      const s = states.get(c.id) ?? offline
      return h('li', {}, h('button', { type: 'button', className: 'contact', onclick: () => chat(c.id) },
        h('span', { className: 'who' }, h('strong', {}, nameOf(c)), h('small', {}, invitedTo(c.id) ? invitation(c, invitedTo(c.id)!) : statusText(s))),
        c.unread > 0 && h('span', { className: 'unread' }, String(c.unread)), line(s.route, s.trying)))
    }))
  }
  if (contacts.length) { update = () => void draw(); await draw() }
}

function nameField() {
  return h('label', { className: 'field' }, h('span', {}, t('yourName')),
    h('input', { type: 'text', name: 'name', value: prefs.name, maxLength: 40, autocomplete: 'given-name', placeholder: t('nameHint'), oninput: (e: Event) => { prefs.name = (e.target as HTMLInputElement).value } }))
}
const subBar = (title: string, back: () => void = home) => h('header', { className: 'bar' }, iconButton(ArrowLeft, t('back'), back), h('h1', {}, title))

// ── Pairing ─────────────────────────────────────────────────

function showCode() {
  const host = hostInvite(pool, prefs.name, p => void addPaired(p))
  const url = `${location.origin}${location.pathname}#j=${encodeInvite(host.invite)}`
  const qr = h('div', { className: 'qr', role: 'img', 'aria-label': 'QR' })
  qr.innerHTML = renderSVG(url, { ecc: 'M', border: 3 })
  const status = h('p', { className: 'wait', role: 'status' })
  const copy = h('button', { className: 'btn quiet', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(url) } catch { return }
    copy.replaceChildren(icon(Check, 18), t('copied'))
  } }, icon(Copy, 18), t('copyLink'))
  show('code', subBar(t('showCode')), h('section', { className: 'center' }, h('h2', {}, t('showTitle')), qr, status,
    h('p', { className: 'muted' }, t('showText')), copy, h('p', { className: 'muted small' }, t('linkWarning'))))
  const draw = () => { status.textContent = t(pool.connected ? 'waiting' : 'noRelay'); status.classList.toggle('bad', !pool.connected) }
  const off = pool.onStatus(draw); draw()
  leave = () => { off(); host.stop() }
}

function scan() {
  const video = h('video', { muted: true, playsInline: true, autoplay: true })
  const note = h('p', { className: 'muted', role: 'status' })
  const input = h('input', { type: 'text', inputMode: 'url', autocomplete: 'off', placeholder: 'https://', 'aria-label': t('pasteLink') })
  let stop = () => {}, left = false
  const take = (text: string) => {
    const invite = decodeInvite(text)
    if (!invite) { note.textContent = t('badCode'); return false }
    join(invite)
    return true
  }
  const photo = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: async () => {
    const file = photo.files?.[0]
    photo.value = ''
    if (!file) return
    const text = await readPhoto(file).catch(() => null)
    if (left) return
    if (text) take(text); else note.textContent = t('photoFailed')
  } })
  const shoot = h('button', { type: 'button', className: 'btn primary', hidden: true, onclick: () => photo.click() }, icon(Camera), t('takePhoto'))
  const finder = h('div', { className: 'finder' }, video)
  const noLiveCamera = () => { finder.hidden = true; shoot.hidden = false; note.textContent = t('noCamera') }
  show('scan', subBar(t('scanCode')), h('section', { className: 'center' }, h('h2', {}, t('scanTitle')),
    finder, note, shoot, photo,
    h('form', { className: 'paste', onsubmit: (e: Event) => { e.preventDefault(); take(input.value) } },
      h('label', { className: 'field' }, h('span', {}, t('pasteLink')), input), h('button', { className: 'btn' }, t('join')))))
  leave = () => { left = true; stop() }
  if (!navigator.mediaDevices) return noLiveCamera()
  startScanner(video, take).then(s => { stop = s; if (left) s() }, noLiveCamera)
}

function join(invite: Invite) {
  history.replaceState(null, '', location.pathname + location.search)
  const cancel = new AbortController()
  show('joining', subBar(t('scanCode')), h('section', { className: 'center' }, line('relay', true), h('h2', { role: 'status' }, t('joining'))))
  leave = () => cancel.abort()
  joinInvite(pool, invite, prefs.name, cancel.signal).then(p => { leave = () => {}; return addPaired(p) }, (e: Error) => {
    if (e.message === 'aborted') return
    leave = () => {}
    show('joining', subBar(t('scanCode')), h('section', { className: 'center' }, line('offline', false), h('h2', { role: 'alert' }, t('joinFailed')),
      h('button', { className: 'btn primary', type: 'button', onclick: () => join(invite) }, t('tryAgain'))))
  })
}

function askJoin(invite: Invite) {
  show('joining', subBar(t('scanCode')), h('section', { className: 'center' }, line('relay', false), h('h2', {}, t('joinAsk')), nameField(),
    h('button', { className: 'btn primary', type: 'button', onclick: () => join(invite) }, t('join'))))
}

// ── Chat ────────────────────────────────────────────────────

async function chat(id: string) {
  const contact = await store.contact(id), link = links.get(id)
  if (!contact || !link) return home()
  const wire = h('span'), status = h('small', { role: 'status' })
  const invited = inviteBar(contact)
  const log = h('ol', { className: 'log', 'aria-live': 'polite' })
  const hint = h('p', { className: 'hint muted small' })
  const input = h('textarea', { rows: 1, maxLength: MAX_TEXT, placeholder: t('message'), 'aria-label': t('message'), enterKeyHint: 'send' })
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 132) + 'px' }
  const submit = () => {
    const text = input.value.trim()
    if (!text) return
    input.value = ''; grow(); input.focus()
    void link.send(text)
  }
  input.addEventListener('input', grow)
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } })

  show('chat',
    h('header', { className: 'bar' }, iconButton(ArrowLeft, t('back'), home),
      h('button', { type: 'button', className: 'peer', onclick: () => details(contact) },
        h('span', { className: 'who' }, h('strong', {}, nameOf(contact)), status), wire), iconButton(Gamepad2, t('games'), () => pickGame(contact))),
    invited.el, log, hint,
    h('form', { className: 'composer', onsubmit: (e: Event) => { e.preventDefault(); submit() } }, input,
      h('button', { className: 'send', 'aria-label': t('send'), title: t('send'), onpointerdown: (e: Event) => e.preventDefault() }, icon(SendHorizontal))))

  const drawState = () => {
    const s = states.get(id) ?? offline
    status.textContent = statusText(s)
    wire.replaceChildren(line(s.route, s.trying))
    invited.refresh()
    hint.textContent = s.route === 'offline' && pool.connected ? t('waits') : ''
  }
  const rows = new Map<string, HTMLElement>()
  let drawing = false, again = false
  const drawLog = async () => {
    if (drawing) { again = true; return }
    drawing = true
    do {
      again = false
      const all = await store.messages(id)
      const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80
      const isNew = all.length !== rows.size
      if (isNew && !rows.size) log.replaceChildren()
      for (const m of all) {
        const key = m.dir + m.seq
        let row = rows.get(key)
        if (!row) { row = bubble(m); rows.set(key, row); log.append(row) }
        if (m.dir === 'out') mark(row, m, link.confirmed)
      }
      if (!all.length) log.replaceChildren(h('li', { className: 'none muted' }, t('chatEmpty')))
      if (isNew && (near || all.at(-1)?.dir === 'out')) log.scrollTop = log.scrollHeight
    } while (again)
    drawing = false
    if (document.visibilityState === 'visible') await store.patch(id, c => { c.unread = 0 })
  }
  update = (what, which) => { if (which && which !== id) return; if (what === 'state') drawState(); else void drawLog() }
  drawState()
  await drawLog()
}

function bubble(m: Message) {
  const time = new Date(m.at).toLocaleTimeString(prefs.lang, { hour: '2-digit', minute: '2-digit' })
  return h('li', { className: 'msg ' + m.dir }, h('p', {}, m.text), h('span', { className: 'meta' }, time, h('span', { className: 'mark' })))
}
function mark(row: HTMLElement, m: Message, confirmed: number) {
  const [key, node]: [Key, typeof Check] = m.seq <= confirmed ? ['delivered', CheckCheck] : m.relayed ? ['sent', Check] : ['queued', Clock]
  const el = row.querySelector<HTMLElement>('.mark')!
  if (el.dataset.mark === key) return
  el.dataset.mark = key
  el.title = t(key)
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', t(key))
  el.replaceChildren(icon(node, 14))
}

// ── Sheets ──────────────────────────────────────────────────

function sheet(title: string, ...body: (Node | false)[]) {
  const d = h('dialog', { 'aria-label': title }, h('header', { className: 'bar' }, h('h2', {}, title), iconButton(X, t('close'), () => d.close())), ...body)
  d.addEventListener('close', () => d.remove())
  d.addEventListener('click', e => { if (e.target === d) d.close() })
  document.body.append(d)
  d.showModal()
  return d
}

function details(c: Contact) {
  const s = states.get(c.id) ?? offline
  const code = safetyCode(c.root)
  const path = s.path?.family ? s.path.family + (s.path.local ? `, ${t('localNet')}` : '') : t('unknown')
  const row = (k: Key, v: string) => [h('dt', {}, t(k)), h('dd', {}, v)]
  const d = sheet(t('details'),
    h('dl', {}, ...row('route', statusText({ ...s, rtt: null })), ...(s.route === 'direct' ? [...row('path', path), ...row('delay', s.rtt === null ? '…' : `${s.rtt} ms`)] : []),
      ...row('relays', `${pool.connected} / ${pool.total}`), ...row('safety', `${code.slice(0, 3)} ${code.slice(3)}`)),
    h('p', { className: 'muted small' }, t('safetyText')),
    h('button', { className: 'btn danger', type: 'button', onclick: () => { d.close(); confirmRemove(c) } }, icon(Trash2, 18), t('remove')))
}

function confirmRemove(c: Contact) {
  const d = sheet(t('remove'), h('p', {}, t('removeAsk')), h('div', { className: 'pair' },
    h('button', { className: 'btn', type: 'button', onclick: () => d.close() }, t('cancel')),
    h('button', { className: 'btn danger', type: 'button', onclick: async () => {
      d.close()
      links.get(c.id)?.stop(); links.delete(c.id); states.delete(c.id)
      await store.removeContact(c.id)
      for (const key in GAMES) localStorage.removeItem(saveKey(key, c.id))
      await home()
    } }, t('removeYes'))))
}

function settings() {
  const pick = <T extends string>(label: Key, now: T, options: [T, string][], set: (v: T) => void) =>
    h('fieldset', { className: 'pick' }, h('legend', {}, t(label)), ...options.map(([v, text]) =>
      h('label', {}, h('input', { type: 'radio', name: label, value: v, checked: v === now, onchange: () => set(v) }), h('span', {}, text))))
  const d = sheet(t('settings'), nameField(),
    pick<Lang>('language', prefs.lang, [['en', 'English'], ['es', 'Español']], v => { prefs.lang = v; d.close(); void home().then(settings) }),
    pick<Theme>('theme', prefs.theme, [['system', t('system')], ['light', t('light')], ['dark', t('dark')]], v => { prefs.theme = v }))
}

// ── Start ───────────────────────────────────────────────────

const notice = (title: Key, text: Key, button?: Node) =>
  show('joining', h('section', { className: 'center' }, line('offline', false), h('h2', {}, t(title)), h('p', { className: 'muted' }, t(text)), ...(button ? [button] : [])))

/** iOS lays the keyboard over the page instead of shrinking it. */
function fitKeyboard() {
  const v = window.visualViewport
  if (!v) return
  const fit = () => {
    if (v.scale > 1.01) return
    document.documentElement.style.setProperty('--vh', v.height + 'px')
    window.scrollTo(0, 0)
  }
  v.addEventListener('resize', fit)
  fit()
}

function watchDevice() {
  const wake = (changed: boolean) => { pool.wake(); links.forEach(l => l.wake(changed)) }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wake(false); update('messages') } })
  window.addEventListener('online', () => wake(true))
  ;(navigator as any).connection?.addEventListener?.('change', () => wake(true))
  window.addEventListener('pageshow', e => { if (e.persisted) wake(true) })
  window.addEventListener('pagehide', () => links.forEach(l => l.bye()))
}

async function start() {
  try { store = await Store.open() } catch { return notice('broken', 'brokenText') }
  pool = new RelayPool(net.relays)
  pool.onStatus(() => update('state'))
  for (const c of await store.contacts()) openLink(c)
  watchDevice()
  const fromLink = () => { const i = decodeInvite(location.hash); if (i) askJoin(i); return !!i }
  window.addEventListener('hashchange', fromLink)
  if (!fromLink()) await home()
  if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(() => {})
}

/** Two tabs would both answer as the same phone, so only one may hold the line. */
async function claim(steal = false) {
  if (!navigator.locks) return start()
  let held = false
  await navigator.locks.request('tincan', steal ? { steal } : { ifAvailable: true }, async lock => {
    if (!lock) return
    held = true
    await start()
    await new Promise(() => {})
  }).catch(() => { links.forEach(l => l.stop(false)); links.clear(); pool?.close() })
  if (held) { leave(); leave = () => {} }
  notice('otherTab', 'otherTabText', h('button', { className: 'btn primary', type: 'button', onclick: () => held ? location.reload() : claim(true) }, t('useHere')))
}

applyPrefs()
fitKeyboard()
void claim()
