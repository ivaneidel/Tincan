import { Dices, Play, RotateCcw, SkipForward } from 'lucide'
import { h, icon } from '../ui/dom'
import { t, type Key } from '../ui/i18n'
import { CATS, choose, generalaRules, hold, isOver, newGame, nothing, option, roll, skip, total, type Generala } from './generala-core'
import { fill, gameBar, type GameScreen, type Table } from './screen'
import { nextGame, Synced } from './sync'

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]], 2: [[26, 26], [74, 74]], 3: [[26, 26], [50, 50], [74, 74]], 4: [[26, 26], [74, 26], [26, 74], [74, 74]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]], 6: [[26, 24], [74, 24], [26, 50], [74, 50], [26, 76], [74, 76]],
}
const face = (v: number) => `<svg viewBox="0 0 100 100" aria-hidden="true">${PIPS[v].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10"/>`).join('')}</svg>`

/**
 * Rolls a die on screen: it turns while other numbers go by, then shows the real one. The result never
 * goes by early, so a 1 that lands on 1 is seen to move. For looks only; the roll has already been decided.
 */
const STEPS = [2, 4, 1, 5, 3], STEP_MS = 65
function tumbler(die: HTMLElement, place: number) {
  let timer: ReturnType<typeof setInterval> | undefined
  const stop = () => { clearInterval(timer); timer = undefined; die.classList.remove('tumble') }
  return {
    stop,
    roll(value: number) {
      stop()
      void die.offsetWidth
      die.classList.add('tumble')
      let k = 0
      const next = () => {
        if (k === STEPS.length) { stop(); die.innerHTML = face(value); return }
        die.innerHTML = face(((value - 1 + STEPS[(k++ + place) % STEPS.length]) % 6) + 1)
      }
      timer = setInterval(next, STEP_MS)
      next()
    },
  }
}

export function generalaScreen(o: Table): GameScreen {
  const now = () => performance.now()
  let drawn = nothing
  const sync = new Synced<Generala>(generalaRules.read(o.load()) ?? nothing, generalaRules,
    { others: o.others, relayed: o.relayed, send: (to, m) => void o.send(to, m) }, () => { o.save(sync.state); render() })
  const act = (next: Generala) => { if (next !== sync.state) sync.set(next, now()) }
  const seat = () => sync.state.players.indexOf(o.me)
  const mine = () => sync.state.g > 0 && sync.state.turn === seat() && !isOver(sync.state)
  const name = (id: string) => (id === o.me ? t('you') : o.nameOf(id))

  const bar = gameBar(o, 'Generala')
  const say = h('p', { className: 'turn', role: 'status' })
  const card = h('div', { className: 'card' })
  /** Seats in the order shown: mine first. Rebuilt when the players change. */
  let order: number[] = [], shape = ''
  let heads: HTMLElement[] = [], sums: HTMLElement[] = [], rows: { cat: (typeof CATS)[number]; row: HTMLButtonElement; vals: HTMLElement[] }[] = []
  function layout() {
    const s = sync.state, players = s.g ? s.players : [o.me, ...(o.group ? [] : o.others())], key = players.join()
    if (key === shape) return
    shape = key
    const me = players.indexOf(o.me)
    order = players.map((_, i) => (Math.max(0, me) + i) % players.length)
    heads = order.map(i => h('span', { title: name(players[i]) }, name(players[i])))
    sums = order.map(() => h('b', {}, '0'))
    rows = CATS.map(cat => {
      const vals = order.map(() => h('span', { className: 'val' }))
      const row = h('button', { type: 'button', className: 'cat', onclick: () => { if (mine()) act(choose(sync.state, cat)) } }, h('span', {}, t(('g_' + cat) as Key)), ...vals)
      row.dataset.cat = cat
      return { cat, row, vals }
    })
    card.style.setProperty('--n', String(order.length))
    card.classList.toggle('many', order.length > 2)
    card.replaceChildren(h('div', { className: 'cat head' }, h('span'), ...heads), ...rows.map(r => r.row), h('div', { className: 'cat sum' }, h('span', {}, 'Total'), ...sums))
  }
  const dice = [0, 1, 2, 3, 4].map(i => h('button', { type: 'button', className: 'die', onclick: () => { if (mine()) act(hold(sync.state, i)) } }))
  const tumblers = dice.map(tumbler)
  const hint = h('p', { className: 'muted small' })
  const go = h('button', { type: 'button', className: 'btn primary go', onclick: () => {
    if (canStart()) start()
    else if (mine()) act(roll(sync.state))
    else if (canSkip()) act(skip(sync.state))
  } })

  const start = () => {
    const s = sync.state, players = o.group ? [o.me, ...sync.here(now())].sort() : ['0', '1']
    // Whoever started last time does not start again.
    const last = s.players[s.first], first = last ? (players.indexOf(last) + 1) % players.length : Math.floor(Math.random() * players.length)
    act(newGame(nextGame(s.g), players, first))
  }
  const canStart = () => {
    const s = sync.state, here = sync.here(now())
    if (s.g > 0 && isOver(s)) return !o.group || here.length > 0
    // In a group someone decides when everyone is in. A game whose players all left can be replaced.
    return o.group && here.length > 0 && (s.g === 0 || !s.players.some(p => p !== o.me && here.includes(p)))
  }
  const canSkip = () => {
    const s = sync.state
    return o.group && s.g > 0 && !isOver(s) && seat() >= 0 && !mine() && !sync.present(s.players[s.turn], now())
  }

  function status(s: Generala) {
    const here = sync.here(now())
    if (s.g === 0 || (o.group && canStart() && !isOver(s))) return !here.length ? fill(t(o.group ? 'gameWaitingAny' : 'gameWaiting'), o.peer, 'Generala') : fill(t('ready'), here.map(o.nameOf).join(', '))
    if (isOver(s)) {
      const points = s.cards.map(total), best = Math.max(...points), top = points.flatMap((p, i) => (p === best ? [i] : []))
      if (top.length > 1 && (s.players.length === 2 || top.includes(seat()))) return t('draw')
      return top.includes(seat()) ? t('youWin') : s.players.length === 2 ? t('youLose') : fill(t('theyWin'), top.map(i => name(s.players[i])).join(', '))
    }
    if (mine()) return t('yourTurn')
    const who = s.players[s.turn], text = fill(t(sync.present(who, now()) ? 'theirTurn' : o.group ? 'theirTurnGone' : 'theirTurnAway'), o.nameOf(who))
    return seat() < 0 && o.group ? `${text}. ${t('watching')}` : text
  }

  function render() {
    layout()
    const s = sync.state, my = mine(), over = isOver(s)
    bar.refresh()
    const text = status(s)
    if (say.textContent !== text) say.textContent = text
    say.classList.toggle('mine', my)
    order.forEach((i, col) => {
      const c = s.cards[i]
      sums[col].textContent = String(c ? total(c) : 0)
      heads[col].classList.toggle('on', s.g > 0 && !over && s.turn === i)
      heads[col].classList.toggle('off', o.group && s.g > 0 && s.players[i] !== o.me && !sync.present(s.players[i], now()))
      for (const r of rows) {
        const had = c?.[r.cat] ?? null, may = my && s.turn === i ? option(s, r.cat) : null
        r.vals[col].textContent = had !== null ? String(had) : may === null ? '' : may > 0 ? `+${may}` : order.length > 2 ? '0' : t('crossOut')
        r.vals[col].classList.toggle('new', may !== null)
        if (s.turn === i || !my) { r.row.disabled = may === null; r.row.classList.toggle('open', may !== null && may > 0); r.row.classList.toggle('zero', may === 0) }
      }
    })
    const rolled = s.roll > 0, fresh = s.g === drawn.g && s.n > drawn.n && rolled && (s.roll > drawn.roll || s.turn !== drawn.turn)
    dice.forEach((d, i) => {
      const kept = rolled && s.held[i], value = String(s.dice[i])
      if (fresh && !(kept && drawn.roll > 0)) tumblers[i].roll(s.dice[i])
      else if (d.dataset.v !== value) { tumblers[i].stop(); d.innerHTML = face(s.dice[i]) }
      d.dataset.v = value
      d.disabled = !my || !rolled || s.roll >= 3
      d.classList.toggle('held', kept)
      d.classList.toggle('idle', !rolled)
      d.setAttribute('aria-label', `${s.dice[i]}`)
      d.setAttribute('aria-pressed', String(kept))
    })
    hint.textContent = !my || !rolled ? '' : s.roll >= 3 ? t('pickRow') : s.held.every(Boolean) ? t('allHeld') : t('holdHint')
    const [label, node] = canStart() ? [t(over ? 'playAgain' : 'start'), over ? RotateCcw : Play] : canSkip() ? [t('skipTurn'), SkipForward] : [`${t('roll')} ${Math.min(3, s.roll + 1)}/3`, Dices]
    if (go.dataset.l !== label) { go.dataset.l = label; go.replaceChildren(icon(node, 20), label) }
    go.disabled = !canStart() && !canSkip() && (!my || s.roll >= 3 || (rolled && s.held.every(Boolean)))
    drawn = s
  }

  const timer = setInterval(() => {
    const n = now()
    sync.tick(n)
    if (!o.group && o.me === '0' && sync.state.g === 0 && sync.here(n).length) start()
    render()
  }, 250)
  // Announce at once, so the others see the invitation.
  sync.tick(now())
  render()
  return {
    el: [bar.el, say, card, h('div', { className: 'tray' }, h('div', { className: 'dice' }, ...dice), hint, go)],
    receive: (from, d) => sync.receive(from, d, now()),
    stop() { clearInterval(timer); tumblers.forEach(x => x.stop()); sync.leave() },
  }
}
