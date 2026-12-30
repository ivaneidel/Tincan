import { ArrowLeft, Bot, Camera, Check, CheckCheck, Clock, Copy, Gamepad2, MessageCircle, QrCode, RotateCcw, ScanLine, SendHorizontal, Settings, Trash2, UserPlus, Users, X } from 'lucide'
import { renderSVG } from 'uqr'
import './style.css'
import { GAMES } from './games'
import { HUMAN, MACHINE } from './games/machine'
import { fill, type Table } from './games/screen'
import { loadNetConfig } from './net/config'
import { decodeInvite, encodeInvite, safetyCode, type Invite } from './net/crypto'
import { Groups, MAX_GROUP, MAX_NAME } from './net/groups'
import { Link, MAX_TEXT, type LinkState } from './net/link'
import { hostInvite, joinInvite, type Paired } from './net/pairing'
import { RelayPool } from './net/relay'
import { Store, type Contact, type Group } from './net/store'
import { h, icon, iconButton, line } from './ui/dom'
import { applyPrefs, prefs, t, type Key, type Lang, type Theme } from './ui/i18n'
import { readPhoto, startScanner } from './ui/scanner'
import { Voice, VOICE } from './ui/voice'

const root = document.getElementById('app')!
const net = loadNetConfig()
let store: Store, pool: RelayPool, groups: Groups
const people = new Map<string, Contact>()
const links = new Map<string, Link>()
const states = new Map<string, LinkState>()
/** The open screen registers how to refresh itself and how to clean up. */
let update: (what: 'state' | 'messages', id?: string) => void = () => {}
let leave: () => void = () => {}

function show(screen: string, ...children: Node[]) {
  leave(); leave = () => {}; update = () => {}
  voice.enter(null)
  root.replaceChildren(h('main', { className: 'screen ' + screen }, ...children), voice.pill)
}
const voice = new Voice({
  people: room => {
    const g = groups?.get(room), c = people.get(room)
    if (g) return groups.others(g).map(m => ({ id: m.pk, name: memberName(g, m.pk), link: groups.linkTo(room, m.pk) }))
    return c ? [{ id: c.id, name: nameOf(c), link: links.get(room) }] : []
  },
})
const nameOf = (c: Contact) => c.name || t('friend')
const offline: LinkState = { route: 'offline', trying: false, path: null, rtt: null }

// ── Links ───────────────────────────────────────────────────

function openLink(c: Contact) {
  const link = new Link(c, pool, store, net.stun, {
    state: s => { states.set(c.id, s); update('state', c.id) },
    message: () => update('messages', c.id),
    marks: () => update('messages', c.id),
    app: (channel, data) => (channel === VOICE ? voice.note(c.id, c.id, data) : gameData(c.id, c.role === 0 ? '1' : '0', channel, data)),
    sound: stream => voice.heard(c.id, c.id, stream),
    control: x => groups.fromContact(c.id, x),
  })
  people.set(c.id, c)
  links.set(c.id, link)
  link.start()
}

function openGroups() {
  groups = new Groups(store, (c, on) => new Link(c, pool, store, net.stun, on), async (id, x) => links.get(id)?.sendControl(x), {
    changed: id => update('state', id),
    lines: id => update('messages', id),
    app: (id, member, channel, data) => (channel === VOICE ? voice.note(id, member, data) : gameData(id, member, channel, data)),
    sound: (id, member, stream) => voice.heard(id, member, stream),
    contact: c => void addPrivate(c),
    entered: (waiting, id) => { if (waitingFor === waiting) void chat(id) },
  }, pool)
}

/** The code I just used, while its screen is open. */
let waitingFor = ''
async function addPrivate(c: Pick<Contact, 'id' | 'name' | 'role' | 'root'>) {
  if (!people.has(c.id)) openLink(await store.addContact(c))
  update('state', c.id)
}

/** A conversation is with a contact or a group; both have ids that never clash. */
const titleOf = (id: string) => groups.get(id)?.name || (groups.get(id)?.state === 'joining' ? t('aGroup') : '') || (people.has(id) ? nameOf(people.get(id)!) : t('friend'))
const memberName = (g: Group, pk: string) => g.members.find(m => m.pk === pk)?.name || groups.contactOf(g.id, pk)?.name || t('friend')
const everyLink = () => [...links.values(), ...groups.everyLink()]

function stateOf(id: string): LinkState {
  const g = groups.get(id)
  if (!g) return states.get(id) ?? offline
  const all = groups.others(g).flatMap(m => groups.linkTo(id, m.pk)?.state ?? []), here = all.filter(s => s.route !== 'offline')
  return { ...offline, route: !here.length ? 'offline' : here.every(s => s.route === 'direct') ? 'direct' : 'relay', trying: here.some(s => s.trying) }
}

async function addPaired(p: Paired) {
  if (!links.has(p.id)) openLink(await store.addContact({ id: p.id, name: p.peerName, role: p.role, root: p.root }))
  void navigator.storage?.persist?.()
  await chat(p.id)
}

// ── Games ───────────────────────────────────────────────────

let game: { room: string; key: string; receive(from: string, data: unknown): void } | null = null
/** Who is in which game while we are elsewhere, by room and then by person. */
const invites = new Map<string, Map<string, { key: string; until: number }>>()
function invitedTo(id: string) {
  const open = [...invites.get(id) ?? []].filter(([, i]) => i.until > Date.now())
  if (!open.length) return null
  const key = open[0][1].key
  return { key, who: open.filter(([, i]) => i.key === key).map(([who]) => who) }
}
function invitation(id: string) {
  const i = invitedTo(id), g = groups.get(id)
  return i && fill(t('gameInvite'), g ? i.who.map(pk => memberName(g, pk)).join(', ') : titleOf(id), t(GAMES[i.key].title))
}
const saveKey = (key: string, id: string) => `tincan.game.${key}.${id}`
const endedKey = (key: string, id: string) => `tincan.ended.${key}.${id}`
const forgetGames = (id: string) => { for (const key in GAMES) for (const k of [saveKey, endedKey]) localStorage.removeItem(k(key, id)) }

function gameData(id: string, from: string, key: string, data: unknown) {
  if (!GAMES[key]) return
  if (game?.room === id && game.key === key) return game.receive(from, data)
  // Packets while we are elsewhere mean that person has the game open.
  const before = invitation(id), room = invites.get(id) ?? new Map()
  invites.set(id, room)
  if ((data as { bye?: unknown })?.bye) { if (room.get(from)?.key === key) room.delete(from) }
  else room.set(from, { key, until: Date.now() + GAMES[key].linger })
  if (invitation(id) !== before) update('state', id)
  if (!before && invitation(id)) {
    const timer = setInterval(() => { if (!invitedTo(id)) { clearInterval(timer); update('state', id) } }, 500)
  }
}

function tableFor(id: string, key: string): Table {
  const g = groups.get(id), c = people.get(id), link = links.get(id)
  const common = {
    peer: titleOf(id), state: () => stateOf(id), leave: () => void chat(id),
    load: () => { try { return JSON.parse(localStorage.getItem(saveKey(key, id)) ?? 'null') } catch { return null } },
    save: (s: unknown) => { try { localStorage.setItem(saveKey(key, id), JSON.stringify(s)) } catch { /* full or blocked */ } },
    ended: {
      load: () => { try { return Number(localStorage.getItem(endedKey(key, id))) } catch { return 0 } },
      save: (closed: number) => { try { localStorage.setItem(endedKey(key, id), String(closed)) } catch { /* full or blocked */ } },
    },
  }
  if (!g) {
    const them = c!.role === 0 ? '1' : '0'
    return { ...common, group: false, role: c!.role, me: String(c!.role), others: () => [them], nameOf: () => titleOf(id), relayed: () => stateOf(id).route !== 'direct',
      send: (_to, d) => link!.sendApp(key, d), sendFast: d => link!.sendFast(key, d) }
  }
  const now = () => groups.get(id) ?? g
  return { ...common, group: true, role: 0, me: g.me!.pk, others: () => groups.others(now()).map(m => m.pk), nameOf: pk => memberName(now(), pk),
    relayed: pk => groups.linkTo(id, pk)?.route !== 'direct', send: (to, d) => groups.linkTo(id, to)?.sendApp(key, d) ?? false, sendFast: () => false }
}

function openGame(id: string, key: string) {
  const invite = inviteBar(id), view = GAMES[key].open(tableFor(id, key))
  show(key, view.el[0], invite.el, ...view.el.slice(1))
  voice.enter(id)
  view.el[0].append(voice.button('icon-btn'))
  game = { room: id, key, receive: view.receive }
  for (const [who, i] of invites.get(id) ?? []) if (i.key === key) invites.get(id)!.delete(who)
  invite.refresh()
  update = (what, which) => { if (what === 'state' && which === id) invite.refresh() }
  leave = () => { game = null; view.stop() }
}

/** The machine gets exactly what another phone would: messages, a moment later, and never this screen's own data. */
function openSolo(key: string) {
  const kept = (who: string) => `tincan.game.${key}.solo${who}`
  const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') } catch { return null } }
  const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* full or blocked */ } }
  const own = GAMES[key].alone?.({ load: () => read(kept('')), save: s => write(kept(''), s), leave: () => void home() })
  if (own) {
    show(key, ...own.el)
    leave = () => own.stop()
    return
  }
  let gone = false
  const mail = (deliver: (d: unknown) => void) => (d: unknown) => { const text = JSON.stringify(d); setTimeout(() => { if (!gone) deliver(JSON.parse(text)) }, 0) }
  const machine = GAMES[key].solo!({ send: mail(d => view.receive(MACHINE, d)), load: () => read(kept('.machine')), save: v => write(kept('.machine'), v) })
  const toMachine = mail(d => machine.receive(d))
  const view = GAMES[key].open({
    peer: t('machine'), group: false, solo: true, role: 0, me: HUMAN, others: () => [MACHINE], nameOf: () => t('machine'), relayed: () => false,
    state: () => ({ ...offline, route: 'direct' }), sendFast: () => false, send: (_to, d) => { toMachine(d); return true },
    load: () => read(kept('')), save: s => write(kept(''), s), ended: { load: () => 0, save() {} }, leave: () => void home(),
  })
  view.el[0].append(iconButton(RotateCcw, t('newGame'), () => ask(t('newGame'), t('newGameAsk'), t('newGameYes'), () => { if (!gone) view.restart?.() }), 'restart'))
  show(key, ...view.el)
  leave = () => { gone = true; view.stop(); machine.stop() }
}

function pickSolo() {
  const d = sheet(t('solo'), h('p', { className: 'muted' }, t('soloText')), h('div', { className: 'games' }, ...Object.entries(GAMES).filter(([, g]) => g.solo || g.alone).map(([key, g]) => {
    const b = h('button', { type: 'button', onclick: () => { d.close(); openSolo(key) } }, icon(g.icon, 26), h('span', {}, h('strong', {}, t(g.title))))
    b.dataset.game = key
    return b
  })))
}

function inviteBar(id: string) {
  const el = h('button', { className: 'invite', type: 'button', hidden: true })
  return { el, refresh() {
    const i = invitedTo(id)
    el.hidden = !i
    if (!i) return
    el.onclick = () => openGame(id, i.key)
    el.replaceChildren(icon(GAMES[i.key].icon, 20), h('span', {}, invitation(id)!), h('strong', {}, t('play')))
  } }
}

function pickGame(id: string) {
  const inGroup = !!groups.get(id)
  const d = sheet(t('games'), h('div', { className: 'games' }, ...Object.entries(GAMES).filter(([, g]) => g.group || !inGroup).map(([key, g]) => {
    const b = h('button', { type: 'button', onclick: () => { d.close(); openGame(id, key) } }, icon(g.icon, 26), h('span', {}, h('strong', {}, t(g.title)), h('small', {}, t(g.about))))
    b.dataset.game = key
    return b
  })))
}

const joinStage = (g: Group) => (g.door?.full ? 'joinFull' : (g.door?.until ?? 0) < Date.now() ? 'joinExpired' : 'joinWaiting')
function groupStatus(g: Group): string {
  if (g.state === 'invited') return fill(t('invitedYou'), g.members[0]?.name || t('friend'))
  if (g.state === 'closed') return t('closed')
  if (g.state === 'joining') return t(joinStage(g))
  const others = groups.others(g)
  if (!others.length) return t('alone')
  if (!pool.connected && stateOf(g.id).route === 'offline') return t('noNetwork')
  const here = others.filter(m => (groups.linkTo(g.id, m.pk)?.route ?? 'offline') !== 'offline').length
  return t('hereCount').replace('{n}', String(here + 1)).replace('{total}', String(others.length + 1))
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
  const some = people.size > 0 || groups.visible().length > 0
  show('home',
    h('header', { className: 'bar' }, h('h1', {}, 'Tincan'), iconButton(Bot, t('solo'), pickSolo, 'solo'), iconButton(Users, t('newGroup'), () => newGroup(), 'new-group'), iconButton(Settings, t('settings'), settings, 'settings')),
    some ? list : h('section', { className: 'empty' }, line('direct', false),
      h('h2', {}, t('emptyTitle')), h('p', {}, t('emptyText')), nameField(),
      h('button', { className: 'btn quiet', type: 'button', onclick: pickSolo }, icon(Bot, 20), t('solo'))),
    actions)
  if (!some) { update = (_what, id) => { if (id && groups.get(id)) void home() }; return }
  const draw = async () => {
    const mine = await myContacts(), all = [
      ...mine.map(c => ({ id: c.id, at: c.lastAt, unread: c.unread, text: statusText(stateOf(c.id)), group: false })),
      ...groups.visible().map(g => ({ id: g.id, at: g.lastAt, unread: g.unread, text: groupStatus(g), group: true })),
    ].sort((a, b) => b.at - a.at)
    list.replaceChildren(...all.map(r => {
      const s = stateOf(r.id)
      return h('li', {}, h('button', { type: 'button', className: 'contact' + (r.group ? ' group' : ''), onclick: () => chat(r.id) },
        r.group && icon(Users, 20), h('span', { className: 'who' }, h('strong', {}, titleOf(r.id)), h('small', {}, invitation(r.id) ?? r.text)),
        r.unread > 0 && h('span', { className: 'unread' }, String(r.unread)), line(s.route, s.trying)))
    }))
  }
  update = () => void draw()
  await draw()
}
const myContacts = async () => (await store.contacts()).filter(c => !c.group)

function nameField() {
  return h('label', { className: 'field' }, h('span', {}, t('yourName')),
    h('input', { type: 'text', name: 'name', value: prefs.name, maxLength: 40, autocomplete: 'given-name', placeholder: t('nameHint'), oninput: (e: Event) => { prefs.name = (e.target as HTMLInputElement).value } }))
}
const subBar = (title: string, back: () => void = home) => h('header', { className: 'bar' }, iconButton(ArrowLeft, t('back'), back, 'back'), h('h1', {}, title))

// ── Pairing ─────────────────────────────────────────────────

/** The QR and the button that copies the same thing as a link. */
function codeOf(url: string) {
  const qr = h('div', { className: 'qr', role: 'img', 'aria-label': 'QR' })
  qr.innerHTML = renderSVG(url, { ecc: 'M', border: 3 })
  const copy = h('button', { className: 'btn quiet', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(url) } catch { return }
    copy.replaceChildren(icon(Check, 18), t('copied'))
  } }, icon(Copy, 18), t('copyLink'))
  return [qr, copy] as const
}

function showCode() {
  const host = hostInvite(pool, prefs.name, p => void addPaired(p))
  const url = `${location.origin}${location.pathname}#j=${encodeInvite(host.invite)}`
  const status = h('p', { className: 'wait', role: 'status' }), [qr, copy] = codeOf(url)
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
    if (invite.group) askJoin(invite); else join(invite)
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
  // Shown only once the camera really runs, so that nothing flashes by where it is blocked.
  const finder = h('div', { className: 'finder', hidden: true }, video)
  const noLiveCamera = () => { shoot.hidden = false; note.textContent = t('noCamera') }
  show('scan', subBar(t('scanCode')), h('section', { className: 'center' }, h('h2', {}, t('scanTitle')),
    finder, note, shoot, photo,
    h('form', { className: 'paste', onsubmit: (e: Event) => { e.preventDefault(); take(input.value) } },
      h('label', { className: 'field' }, h('span', {}, t('pasteLink')), input), h('button', { className: 'btn' }, t('join')))))
  leave = () => { left = true; stop() }
  if (!navigator.mediaDevices) return noLiveCamera()
  startScanner(video, take).then(s => { stop = s; if (left) s(); else finder.hidden = false }, noLiveCamera)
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
  history.replaceState(null, '', location.pathname + location.search)
  const go = invite.group ? async () => chat(await groups.knock(invite, prefs.name)) : () => join(invite)
  show('joining', subBar(t('scanCode')), h('section', { className: 'center' }, invite.group ? icon(Users, 48) : line('relay', false), h('h2', {}, t(invite.group ? 'joinGroupAsk' : 'joinAsk')),
    ...(invite.group ? [h('p', { className: 'muted small' }, t('joinNote'))] : []), nameField(),
    h('button', { className: 'btn primary', type: 'button', onclick: go }, t('join'))))
}

/** After using a group's code. One can leave this screen: the request stays, and so does this row at home. */
function waitAtDoor(id: string) {
  const g = groups.get(id)
  if (!g) return void home()
  const title = h('h2', { role: 'status' }), text = h('p', { className: 'muted' }), started = Date.now()
  show('joining', subBar(t('aGroup')), h('section', { className: 'center' }, line('relay', true), title, text,
    h('button', { className: 'btn quiet', type: 'button', onclick: async () => { await groups.leave(id); await home() } }, t('joinCancel'))))
  const draw = () => {
    const now = groups.get(id)
    if (!now) return
    const stage = joinStage(now)
    title.textContent = t(stage === 'joinWaiting' ? 'joining' : stage)
    text.textContent = stage === 'joinWaiting' && Date.now() - started > 6000 ? t('joinAway') : ''
  }
  waitingFor = id
  const timer = setInterval(draw, 1000)
  update = draw
  leave = () => { waitingFor = ''; clearInterval(timer) }
  draw()
}

/** Creator: a code that lets anyone in, until the group is full, a day has passed or it is turned off. */
async function groupCode(id: string) {
  const code = await groups.openDoor(id), g = groups.get(id)
  if (!code || !g) return
  const [qr, copy] = codeOf(`${location.origin}${location.pathname}#j=${code}`), status = h('p', { className: 'wait', role: 'status' })
  show('code', subBar(g.name, () => chat(id)), h('section', { className: 'center' }, h('h2', {}, t('groupCodeTitle')), qr, status, h('p', { className: 'muted' }, t('groupCodeText')), copy,
    h('button', { className: 'btn quiet', type: 'button', onclick: async () => { await groups.closeDoor(id); await chat(id) } }, t('groupCodeOff'))))
  const draw = () => {
    const now = groups.get(id)
    if (!now) return
    const names = groups.others(now).map(m => m.name || t('friend'))
    status.textContent = names.length ? t('groupInside').replace('{n}', String(names.length + 1)).replace('{name}', names.join(', ')) : t('groupCodeWait')
  }
  update = draw
  draw()
}

// ── Chat ────────────────────────────────────────────────────

interface Row { key: string; out: boolean; text: string; at: number; who?: string; mark?: Mark; note?: string }
type Mark = 'queued' | 'sent' | 'delivered'
const MARKS = { queued: Clock, sent: Check, delivered: CheckCheck }

async function chat(id: string) {
  const g = groups.get(id), contact = people.get(id), link = links.get(id)
  if (g?.state === 'invited') return invitedScreen(g)
  if (g?.state === 'joining') return waitAtDoor(id)
  if (!g && (!contact || !link)) return home()
  const rowsNow = async (): Promise<Row[]> => {
    const now = groups.get(id)
    if (!now) return (await store.messages(id)).map(m => ({
      key: m.dir + m.seq, out: m.dir === 'out', text: m.text, at: m.at,
      mark: m.dir === 'in' ? undefined : m.seq <= link!.confirmed ? 'delivered' : m.relayed || m.seq <= link!.handed ? 'sent' : 'queued',
    }))
    return (await store.lines(id)).map(l => {
      const out = l.from === now.me?.pk
      if (!out) return { key: l.mid, out, text: l.text, at: l.at, who: l.name }
      const p = groups.progress(l), some = p.total > 0 && p.delivered < p.total
      return { key: l.mid, out, text: l.text, at: l.at, mark: some ? (p.sent ? 'sent' : 'queued') : 'delivered', note: some && p.delivered ? `${p.delivered}/${p.total}` : '' }
    })
  }
  const send = (text: string) => (g ? groups.say(id, text) : link!.send(text))
  const seen = () => (g ? groups.read(id) : store.patch(id, c => { c.unread = 0 }))

  const wire = h('span'), status = h('small', { role: 'status' }), title = h('strong', {}, titleOf(id))
  const invited = inviteBar(id)
  const log = h('ol', { className: 'log', 'aria-live': 'polite' })
  const hint = h('p', { className: 'hint muted small' })
  const input = h('textarea', { rows: 1, maxLength: MAX_TEXT, placeholder: t('message'), 'aria-label': t('message'), enterKeyHint: 'send' })
  const talk = h('span')
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 132) + 'px' }
  const submit = () => {
    const text = input.value.trim()
    if (!text) return
    input.value = ''; grow(); input.focus()
    void send(text)
  }
  input.addEventListener('input', grow)
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() } })
  const composer = h('form', { className: 'composer', onsubmit: (e: Event) => { e.preventDefault(); submit() } }, input, talk,
    h('button', { className: 'send', 'aria-label': t('send'), title: t('send'), onpointerdown: (e: Event) => e.preventDefault() }, icon(SendHorizontal)))
  const play = iconButton(Gamepad2, t('games'), () => pickGame(id))

  show('chat',
    h('header', { className: 'bar' }, iconButton(ArrowLeft, t('back'), home, 'back'),
      h('button', { type: 'button', className: 'peer', onclick: () => (g ? groupDetails(id) : details(contact!)) },
        h('span', { className: 'who' }, title, status), wire), play),
    invited.el, log, hint, composer)
  voice.enter(id)
  talk.replaceWith(voice.button('send'))

  const drawState = () => {
    const s = stateOf(id), now = groups.get(id)
    if (g && !now) return void home()
    status.textContent = now ? groupStatus(now) : statusText(s)
    title.textContent = titleOf(id)
    wire.replaceChildren(line(s.route, s.trying))
    invited.refresh()
    composer.hidden = play.hidden = now?.state === 'closed'
    hint.textContent = !now && s.route === 'offline' && pool.connected ? t('waits') : ''
  }
  const rows = new Map<string, HTMLElement>()
  let drawing = false, again = false
  const drawLog = async () => {
    if (drawing) { again = true; return }
    drawing = true
    do {
      again = false
      const all = await rowsNow()
      const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80
      const isNew = all.length !== rows.size
      if (isNew && !rows.size) log.replaceChildren()
      let last: Row | undefined
      for (const r of all) {
        let el = rows.get(r.key)
        if (!el) { el = bubble(r, r.who !== undefined && !(last && last.who === r.who && !last.out)); rows.set(r.key, el); log.append(el) }
        if (r.mark) mark(el, r.mark, r.note ?? '')
        last = r
      }
      if (!all.length) log.replaceChildren(h('li', { className: 'none muted' }, t(g ? 'groupEmpty' : 'chatEmpty')))
      if (isNew && (near || last?.out)) log.scrollTop = log.scrollHeight
    } while (again)
    drawing = false
    if (document.visibilityState === 'visible') await seen()
  }
  update = (what, which) => { if (which && which !== id) return; if (what === 'state') drawState(); else void drawLog() }
  drawState()
  await drawLog()
}

function bubble(r: Row, named: boolean) {
  const time = new Date(r.at).toLocaleTimeString(prefs.lang, { hour: '2-digit', minute: '2-digit' })
  return h('li', { className: 'msg ' + (r.out ? 'out' : 'in') }, named && h('strong', { className: 'by' }, r.who || t('friend')), h('p', {}, r.text),
    h('span', { className: 'meta' }, time, h('span', { className: 'count' }), h('span', { className: 'mark' })))
}
function mark(row: HTMLElement, key: Mark, note: string) {
  const el = row.querySelector<HTMLElement>('.mark')!, count = row.querySelector<HTMLElement>('.count')!
  if (count.textContent !== note) count.textContent = note
  const [n, total] = note.split('/'), label = note ? t('deliveredTo').replace('{n}', n).replace('{total}', total) : t(key)
  if (el.dataset.mark === key && el.title === label) return
  el.dataset.mark = key
  el.title = label
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', label)
  el.replaceChildren(icon(MARKS[key], 14))
}

// ── Groups ──────────────────────────────────────────────────

/** A list of my contacts to tick, up to `room` of them. */
async function chooser(room: number, skip: string[] = []) {
  const chosen = new Set<string>(), boxes: HTMLInputElement[] = []
  const list = (await myContacts()).filter(c => !skip.includes(c.id)).map(c => {
    const box = h('input', { type: 'checkbox', name: 'who', value: c.id, onchange: () => {
      if (box.checked) chosen.add(c.id); else chosen.delete(c.id)
      for (const b of boxes) b.disabled = !b.checked && chosen.size >= room
      changed()
    } })
    boxes.push(box)
    return h('label', { className: 'tick' }, box, h('span', {}, nameOf(c)))
  })
  let changed = () => {}
  return { list, chosen, onChange: (fn: () => void) => { changed = fn } }
}

async function newGroup() {
  const who = await chooser(MAX_GROUP - 1)
  const name = h('input', { type: 'text', maxLength: MAX_NAME, autocomplete: 'off', required: true, oninput: () => check() })
  const go = h('button', { className: 'btn primary', disabled: true }, t('create'))
  const check = () => { go.disabled = !name.value.trim() }
  who.onChange(check)
  show('new-group', subBar(t('newGroup')), h('form', { className: 'form', onsubmit: async (e: Event) => {
    e.preventDefault()
    go.disabled = true
    const g = await groups.create(name.value, prefs.name, [...who.chosen])
    // With nobody chosen, the code is the only way in.
    if (who.chosen.size) await chat(g.id); else await groupCode(g.id)
  } }, h('label', { className: 'field' }, h('span', {}, t('groupName')), name),
    ...(prefs.name ? [] : [nameField()]),
    ...(who.list.length ? [h('fieldset', { className: 'ticks' }, h('legend', {}, t('groupWho')), ...who.list)] : []), h('p', { className: 'muted small' }, t('groupCodeLater')), h('p', { className: 'muted small' }, t('groupNote')), go))
}

function invitedScreen(g: Group) {
  const by = fill(t('invitedYou'), g.members[0]?.name || t('friend'))
  show('joining', subBar(g.name), h('section', { className: 'center' }, icon(Users, 48), h('h2', {}, by), h('p', { className: 'muted small' }, t('joinNote')), nameField(),
    h('button', { className: 'btn primary', type: 'button', onclick: async () => { await groups.accept(g.id, prefs.name); await chat(g.id) } }, t('accept')),
    h('button', { className: 'btn quiet', type: 'button', onclick: async () => { await groups.decline(g.id); await home() } }, t('decline'))))
  void groups.read(g.id)
}

function groupDetails(id: string) {
  const g = groups.get(id)
  if (!g?.me) return
  const boss = groups.isCreator(g) && g.state === 'open'
  const code = (pk: string) => { const c = groups.contactOf(id, pk); if (!c) return ''; const s = safetyCode(c.root); return `${s.slice(0, 3)} ${s.slice(3)}` }
  const row = (name: string, small: string, side: string, onRemove?: () => void, onWrite?: () => void) => h('li', {}, h('span', { className: 'who' }, h('strong', {}, name), h('small', {}, small)), h('span', { className: 'code' }, side),
    onWrite && iconButton(MessageCircle, fill(t('writePrivately'), name), onWrite, 'write'),
    onRemove && iconButton(X, fill(t('removeMember'), name), onRemove, 'remove'))
  const d = sheet(g.name, h('ul', { className: 'members' },
    ...g.members.map(m => {
      const me = m.pk === g.me!.pk, link = groups.linkTo(id, m.pk), name = me ? t('you') : m.name || t('friend')
      const about = [m.pk === g.creator && t('creator'), !me && link && statusText(link.state)].filter(Boolean).join(' · ')
      return row(name, about, me ? '' : code(m.pk), boss && !me ? () => { d.close(); ask(fill(t('removeMember'), name), '', t('removeYes'), () => groups.remove(id, m.pk)) } : undefined,
        me || g.state !== 'open' ? undefined : async () => { d.close(); const c = await groups.writePrivately(id, m.pk); if (c) { await addPrivate(c); await chat(c.id) } })
    }),
    ...g.asked.map(c => row(titleOf(c), t('groupAsked'), '', () => { d.close(); void groups.cancelInvite(id, c) }))),
    h('p', { className: 'muted small' }, t('groupSafety')),
    boss && groups.room(g) > 0 && h('button', { className: 'btn primary', type: 'button', onclick: () => { d.close(); void groupCode(id) } }, icon(QrCode, 18), t('groupCode')),
    boss && people.size > 0 && h('button', { className: 'btn', type: 'button', onclick: () => { d.close(); void addPeople(id) } }, icon(UserPlus, 18), t('addPeople')),
    h('button', { className: 'btn danger', type: 'button', onclick: () => {
      d.close()
      ask(t('leaveGroup'), t('leaveAsk') + (groups.isCreator(g) ? ' ' + t('leaveCreator') : ''), t('leaveYes'), async () => { await groups.leave(id); forgetGames(id); await home() })
    } }, icon(Trash2, 18), t('leaveGroup')))
}

async function addPeople(id: string) {
  const g = groups.get(id)
  if (!g) return
  const room = groups.room(g), who = await chooser(room, g.asked)
  const go = h('button', { className: 'btn primary', type: 'button', disabled: true, onclick: () => { d.close(); void groups.invite(id, [...who.chosen]) } }, t('addPeople'))
  who.onChange(() => { go.disabled = !who.chosen.size })
  const d = room < 1 ? sheet(t('addPeople'), h('p', {}, t('groupFull'))) : sheet(t('addPeople'), who.list.length ? h('fieldset', { className: 'ticks' }, ...who.list) : h('p', {}, t('noOneToAdd')), go)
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

function ask(title: string, text: string, yes: string, act: () => unknown) {
  const d = sheet(title, h('p', {}, text), h('div', { className: 'pair' },
    h('button', { className: 'btn', type: 'button', onclick: () => d.close() }, t('cancel')),
    h('button', { className: 'btn danger', type: 'button', onclick: () => { d.close(); void act() } }, yes)))
}
function confirmRemove(c: Contact) {
  ask(t('remove'), t('removeAsk'), t('removeYes'), async () => {
    links.get(c.id)?.stop(); links.delete(c.id); states.delete(c.id); people.delete(c.id)
    await store.removeContact(c.id)
    forgetGames(c.id)
    await home()
  })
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
  const wake = (changed: boolean) => { pool.wake(); everyLink().forEach(l => l.wake(changed)) }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wake(false); update('messages') } })
  window.addEventListener('online', () => wake(true))
  ;(navigator as any).connection?.addEventListener?.('change', () => wake(true))
  // iOS ignores the viewport's zoom limits, so its pinch gesture is refused here.
  for (const e of ['gesturestart', 'gesturechange']) document.addEventListener(e, x => x.preventDefault(), { passive: false })
  window.addEventListener('pageshow', e => { if (e.persisted) wake(true) })
  window.addEventListener('pagehide', () => everyLink().forEach(l => l.bye()))
}

async function start() {
  try { store = await Store.open() } catch { return notice('broken', 'brokenText') }
  pool = new RelayPool(net.relays)
  pool.onStatus(() => update('state'))
  openGroups()
  for (const c of await myContacts()) openLink(c)
  await groups.load()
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
  // A page that is just closing, as when reloading or following a link, holds the lock a moment longer.
  await navigator.locks.request('tincan', steal ? { steal } : { signal: AbortSignal.timeout(1500) }, async () => {
    held = true
    await start()
    await new Promise(() => {})
  }).catch(() => { if (groups) { everyLink().forEach(l => l.stop(false)); groups.stop() } links.clear(); pool?.close() })
  if (held) { leave(); leave = () => {} }
  notice('otherTab', 'otherTabText', h('button', { className: 'btn primary', type: 'button', onclick: () => held ? location.reload() : claim(true) }, t('useHere')))
}

applyPrefs()
fitKeyboard()
void claim()
