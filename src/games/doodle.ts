import { Play, SendHorizontal, SkipForward } from 'lucide'
import { h, icon } from '../ui/dom'
import { prefs, t, type Key } from '../ui/i18n'
import { defaults, doodleRules, drawer, finish, guess, LEVELS, MEDIUM, newDoodle, noDoodle, pick, SECS, together, total, turnKey, TURNS, type Doodle, type Setup } from './doodle-core'
import { endingFor, endVote } from './ending'
import { InkIn, InkOut, type InkMsg } from './ink'
import { levelNames, options, pad, Painter } from './pad'
import { endModal, fill, gameBar, type GameScreen, type Table } from './screen'
import { nextGame, Synced } from './sync'
import { choices, WORDS, type Word } from './words'

/** What only the drawing phone knows. Kept, so a reload does not lose the turn. */
interface Secret { key: string; options: string[]; word: string; ends: number; ink: number[] }
interface Kept { s?: unknown; secret?: Secret; used?: string[]; setup?: Partial<Setup> }
type Guess = { id: number; text: string }
type Private = InkMsg | { p: 'have'; key: string; n: number } | { p: 'guess'; key: string; list: Guess[] }

const LATE_GUESSES = 4000, REMEMBER = 150
const find = (en: string): Word | null => WORDS.find(w => w.en === en) ?? null
const put = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text }

export function doodleScreen(o: Table): GameScreen {
  const now = () => performance.now()
  const kept = (o.load() ?? {}) as Kept
  let secret: Secret = typeof kept.secret?.key === 'string' && Array.isArray(kept.secret.ink) ? kept.secret : { key: '', options: [], word: '', ends: 0, ink: [] }
  let used = Array.isArray(kept.used) ? kept.used : [], setup: Partial<Setup> = kept.setup ?? {}
  let savedAt = 0, unsaved = false
  const save = () => { savedAt = now(); unsaved = false; o.save({ s: sync.state, secret, used, setup } satisfies Kept) }
  const sync = new Synced<Doodle>(doodleRules.read(kept.s) ?? noDoodle, doodleRules, { others: o.others, relayed: o.relayed, send: (to, m) => void o.send(to, m) }, () => {
    const w = sync.state.last?.word?.en
    if (w && used[used.length - 1] !== w) used = [...used.filter(x => x !== w), w].slice(-REMEMBER)
    save(); render()
  }, endingFor(o, noDoodle, s => ({ g: s.g, players: s.players, over: s.phase === 'over' })))
  const act = (next: Doodle) => { if (next !== sync.state) sync.set(next, now()) }

  // ── Who may do what ───────────────────────────────────────
  const seat = () => sync.state.players.indexOf(o.me)
  const live = (s = sync.state) => s.g > 0 && s.phase !== 'over'
  const mine = () => live() && drawer(sync.state) === seat()
  const drawing = () => sync.state.phase === 'draw' && mine() && secret.key === turnKey(sync.state)
  const guessing = () => sync.state.phase === 'draw' && seat() >= 0 && !mine()
  const name = (id: string) => (id === o.me ? t('you') : o.nameOf(id))
  const shown = (w: { en: string; es: string }) => w[prefs.lang]
  const company = () => { const here = sync.here(now()); return sync.state.players.some(p => p !== o.me && here.includes(p)) }
  const canStart = () => {
    const s = sync.state
    return sync.here(now()).length > 0 && (s.g === 0 || again || (o.group && live() && !company()))
  }
  const canSkip = () => o.group && live() && seat() >= 0 && !mine() && !sync.present(sync.state.players[drawer(sync.state)], now())

  // ── Starting ──────────────────────────────────────────────
  /** After a game: the settings are shown again before the next one. */
  let again = false
  const wanted = (): Setup => ({ ...defaults(o.group ? sync.here(now()).length + 1 : 2), ...setup })
  const start = () => {
    if (!canStart()) return
    const s = sync.state, players = o.group ? [o.me, ...sync.here(now())].sort() : ['0', '1'], last = s.players[s.first]
    // Whoever started last time does not start again.
    act(newDoodle(nextGame(sync.last), players, last ? (players.indexOf(last) + 1) % players.length : Math.floor(Math.random() * players.length), wanted()))
  }

  // ── The drawing ───────────────────────────────────────────
  let out: InkOut | null = null, view: InkIn | null = null
  let log: number[] = secret.ink, to = log.length, until = Infinity, turn = ''
  const painter = new Painter()
  const timeLeft = () => (drawing() ? secret.ends - Date.now() : until - now())
  const tools = pad(painter, () => (drawing() && timeLeft() > 0 ? secret.ink : null), ended => { if (ended) save(); else unsaved = true })
  const outlet = () => (out ??= new InkOut({ relayed: o.relayed, send: (id, m) => o.send(id, { p: 'ink', key: secret.key, left: Math.max(0, secret.ends - Date.now()), ...m } satisfies InkMsg) }))
  const choose = (w: Word) => {
    if (sync.state.phase !== 'pick' || !mine() || !company()) return
    secret = { ...secret, word: w.en, ends: Date.now() + sync.state.secs * 1000, ink: [] }
    out = null
    tools.reset()
    act(pick(sync.state, w.kind))
  }

  // ── Guesses: repeated until the drawing phone has judged them ─
  let pending: Guess[] = [], sentAt = 0, lastId = 0
  const post = () => {
    if (!pending.length) return
    sentAt = now()
    o.send(sync.state.players[drawer(sync.state)], { p: 'guess', key: turnKey(sync.state), list: pending } satisfies Private)
  }
  const tell = () => {
    const text = input.value.trim()
    if (!text || !guessing()) return
    lastId = Math.max(lastId, ...sync.state.said.filter(x => x.seat === seat()).map(x => x.id)) + 1
    pending = [...pending, { id: lastId, text: text.slice(0, 40) }].slice(-10)
    input.value = ''
    post(); render()
  }

  function private_(from: string, m: Private) {
    const s = sync.state, key = turnKey(s), artist = from === s.players[drawer(s)]
    if (m.key !== key || s.phase !== 'draw') return
    if (m.p === 'ink' && artist && !mine()) {
      watch(key)
      view!.receive(m.at, m.d, now())
      // The quickest message gives the best idea of when the time is up.
      if (Number.isFinite(m.left)) until = Math.min(until, now() + m.left)
    } else if (m.p === 'have' && drawing() && Number.isSafeInteger(m.n)) outlet().rewind(from, m.n)
    else if (m.p === 'guess' && drawing() && Array.isArray(m.list)) {
      const word = find(secret.word), who = s.players.indexOf(from)
      let next = s
      if (word) for (const g of m.list.slice(0, 10)) if (Number.isSafeInteger(g?.id) && typeof g.text === 'string') next = guess(next, who, g.id, g.text, word)
      act(next)
    }
  }
  function watch(key: string) { if (view?.key !== key) { view = new InkIn(key, now()); log = view.log; to = 0; until = now() + sync.state.secs * 1000 } }

  // ── Elements ──────────────────────────────────────────────
  const bar = gameBar(o, t('doodle'))
  const vote = endVote(o, sync, bar.el)
  const say = h('p', { className: 'say', role: 'status' }), clock = h('b', { className: 'clock', hidden: true }), info = h('p', { className: 'muted small' })
  const chips = h('ul', { className: 'chips', hidden: true })
  const turns = options('turns', t('dTurns'), TURNS, v => { setup = { ...setup, turns: v }; save() }), secs = options('secs', t('dSecs'), SECS, v => { setup = { ...setup, secs: v }; save() }), level = options('level', t('dLevel'), LEVELS, v => { setup = { ...setup, level: v }; save() }, levelNames())
  const lobby = h('div', { className: 'lobby' }, level.el, turns.el, secs.el, h('button', { type: 'button', className: 'btn primary start', onclick: start }, icon(Play, 18), t('start')))
  const stage = h('div', { className: 'sheet' }, painter.el), words = h('div', { className: 'words' })
  const skip = h('button', { type: 'button', className: 'btn', hidden: true, onclick: () => { if (canSkip()) act(finish(sync.state, -1, null)) } }, icon(SkipForward, 18), t('skipTurn'))
  const said = h('ul', { className: 'said' })
  const input = h('input', { type: 'text', maxLength: 40, placeholder: t('dGuess'), 'aria-label': t('dGuess'), autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: false, enterkeyhint: 'send' })
  const send = h('button', { type: 'submit', className: 'send', 'aria-label': t('send') }, icon(SendHorizontal))
  // Keeps the keyboard open after a guess.
  send.addEventListener('pointerdown', e => e.preventDefault())
  const form = h('form', { className: 'guess', onsubmit: (e: Event) => { e.preventDefault(); tell() } }, input, send)
  const end = endModal(o, () => { again = true; end.hide(); render() })
  const head = h('div', { className: 'about' }, h('div', {}, say, info), clock)

  function before(s: Doodle) {
    const l = s.last
    if (!l) return ''
    const who = l.by < 0 ? t('dNobody') : l.by === seat() ? t('dYouGot') : fill(t('dGot'), name(s.players[l.by]))
    return l.word ? `${who} ${t('dWas').replace('{word}', shown(l.word))}` : fill(t('dGone'), name(s.players[l.seat]))
  }
  function status(s: Doodle): string {
    const here = sync.here(now()), artist = s.players[drawer(s)]
    if (s.g === 0 || again || canStart()) return here.length ? fill(t('ready'), here.map(o.nameOf).join(', ')) : fill(t(o.group ? 'gameWaitingAny' : 'gameWaiting'), o.peer, t('doodle'))
    if (s.phase === 'over') {
      if (together(s)) return t('dTogether').replace('{n}', String(s.score[0])).replace('{total}', String(total(s)))
      const best = Math.max(...s.score), top = s.players.filter((_, i) => s.score[i] === best)
      return top.length > 1 && top.includes(o.me) ? t('draw') : top.includes(o.me) ? t('youWin') : fill(t('theyWin'), top.map(name).join(', '))
    }
    if (mine()) {
      if (s.phase === 'draw') { const w = find(secret.word); return w ? t('dDraw').replace('{word}', shown(w)) : '' }
      return company() ? t('dPick') : fill(t(o.group ? 'gameWaitingAny' : 'gameWaiting'), o.peer, t('doodle'))
    }
    if (!sync.present(artist, now())) return fill(t(o.group ? 'theirTurnGone' : 'theirTurnAway'), o.nameOf(artist))
    return fill(t(s.phase === 'draw' ? 'dDrawing' : 'dPicking'), o.nameOf(artist))
  }

  function render() {
    const s = sync.state, over = s.g > 0 && s.phase === 'over', open = s.g === 0 || again || canStart(), here = sync.here(now())
    bar.refresh()
    put(say, status(s))
    const count = t('dCount').replace('{n}', String(Math.min(total(s), s.turn + 1))).replace('{total}', String(total(s)))
    const parts = open || over ? [] : [count, together(s) ? t('dHits').replace('{n}', String(s.score[0])) : '', s.phase === 'draw' ? t(('k_' + s.kind) as Key) : before(s), seat() < 0 ? t('watching') : '']
    put(info, parts.filter(Boolean).join(' · '))
    lobby.hidden = !open; stage.hidden = open
    if (open) { const w = wanted(); turns.show(w.turns); secs.show(w.secs); level.show(w.level ?? MEDIUM); (lobby.lastElementChild as HTMLButtonElement).disabled = !here.length }

    chips.hidden = open || together(s)
    const key = JSON.stringify([s.players, s.score, here, drawer(s), s.phase])
    if (chips.dataset.k !== key) {
      chips.dataset.k = key
      chips.replaceChildren(...s.players.map((p, i) => h('li', { className: `${p === o.me ? 'me' : here.includes(p) ? '' : 'off'}${live(s) && i === drawer(s) ? ' on' : ''}` }, h('span', {}, name(p)), h('b', {}, String(s.score[i])))))
    }
    tools.tools.hidden = !drawing()
    form.hidden = open || !guessing()
    skip.hidden = open || !canSkip()

    const offered = !open && s.phase === 'pick' && mine() && secret.key === turnKey(s) ? secret.options : [], offer = JSON.stringify([offered, prefs.lang])
    words.hidden = !offered.length
    if (words.dataset.k !== offer) { words.dataset.k = offer; words.replaceChildren(...offered.map(find).filter(w => !!w).map(w => h('button', { type: 'button', className: 'btn', onclick: () => choose(w) }, shown(w)))) }
    for (const b of words.children) (b as HTMLButtonElement).disabled = !company()

    said.hidden = open || s.phase !== 'draw'
    const waiting = pending.filter(p => !s.said.some(x => x.seat === seat() && x.id === p.id)), lines = JSON.stringify([s.said, waiting])
    if (said.dataset.k !== lines) {
      said.dataset.k = lines
      said.replaceChildren(...waiting.map(p => h('li', { className: 'wait' }, p.text)).reverse(),
        ...[...s.said].reverse().map(x => h('li', { className: x.near ? 'near' : '' }, x.seat === seat() ? '' : h('small', {}, name(s.players[x.seat])), x.text, x.near && h('small', {}, t('dNear')))))
    }
    if (over && !again) {
      const best = Math.max(...s.score), order = s.players.map((p, i) => ({ p, n: s.score[i] })).sort((a, b) => b.n - a.n)
      end.show(s.g, status(s), together(s) ? [] : order.map(x => [name(x.p), String(x.n)]), order.filter(x => x.n === best).map(x => x.p), here)
    } else end.hide()
  }

  // ── Clockwork ─────────────────────────────────────────────
  function step() {
    const s = sync.state, n = now(), key = turnKey(s)
    if (key !== turn) { turn = key; pending = []; lastId = 0; if (live(s)) again = false }
    if (live(s) && mine()) {
      if (secret.key !== key) {
        if (s.phase === 'draw') return act(finish(s, -1, null)) // This phone forgot its word, so nobody can judge.
        secret = { key, options: choices(s.level ?? MEDIUM, used).map(w => w.en), word: '', ends: 0, ink: [] }
        save()
      }
      if (s.phase === 'draw') {
        if (log !== secret.ink) log = secret.ink
        outlet().flush(secret.ink, sync.here(n), n)
        // Over relays the last guesses are still on their way.
        if (Date.now() > secret.ends + (s.players.some(p => p !== o.me && o.relayed(p)) ? LATE_GUESSES : 0)) act(finish(s, -1, find(secret.word)))
      }
    } else if (live(s) && s.phase === 'draw') {
      watch(key)
      const artist = s.players[drawer(s)]
      if (view!.ask(n, o.relayed(artist))) o.send(artist, { p: 'have', key, n: view!.log.length } satisfies Private)
      pending = pending.filter(p => !s.said.some(x => x.seat === seat() && x.id >= p.id))
      if (pending.length && n - sentAt > (o.relayed(artist) ? 5000 : 2000)) post()
    }
    if (unsaved && n - savedAt > 1500) save()
  }
  let frame = 0, ticked = 0, before_ = now(), phase = ''
  const loop = () => {
    const n = now(), dt = n - before_
    before_ = n
    step()
    if (n - ticked > 200) { ticked = n; sync.tick(n); render() }
    else { const p = `${turn}${sync.state.phase}${again}`; if (p !== phase) { phase = p; render() } }
    if (log === secret.ink) to = log.length
    else if (to < log.length) {
      // What arrives in large pieces is drawn at a steady pace instead of all at once.
      const artist = sync.state.players[drawer(sync.state)], slow = sync.state.phase === 'draw' && !!artist && o.relayed(artist)
      to = Math.min(log.length, to + Math.max(1, Math.ceil(((log.length - to) * dt) / (slow ? 900 : 50))))
    }
    painter.paint(log, to)
    const left = timeLeft(), show = live() && sync.state.phase === 'draw' && Number.isFinite(left)
    clock.hidden = !show
    if (show) { const v = Math.max(0, Math.ceil(left / 1000)); put(clock, String(v)); clock.classList.toggle('soon', v <= 10) }
    frame = requestAnimationFrame(loop)
  }
  // The keyboard leaves little room: the drawing matters most.
  const size = new ResizeObserver(([e]) => { const main = e.target.parentElement; main?.classList.toggle('short', main.clientHeight < 500) })
  size.observe(stage); size.observe(head)
  const body = h('div', { className: 'foot-area' }, said, words, tools.tools, skip, form)
  sync.tick(now())
  render()
  frame = requestAnimationFrame(loop)
  return {
    el: [bar.el, chips, head, lobby, stage, body],
    receive: (from, d) => { const m = d as Private; if (m?.p) private_(from, m); else sync.receive(from, d, now()) },
    stop() { cancelAnimationFrame(frame); size.disconnect(); if (unsaved) save(); vote.stop(); end.hide(); sync.leave() },
  }
}
