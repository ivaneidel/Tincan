import { Dices, RotateCcw } from 'lucide'
import type { Role } from '../net/crypto'
import { h, icon } from '../ui/dom'
import { t, type Key } from '../ui/i18n'
import { CATS, choose, generalaRules, hold, isOver, newGame, nothing, option, roll, total, type Generala } from './generala-core'
import { fill, gameBar, type GameScreen, type Table } from './screen'
import { Synced } from './sync'

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]], 2: [[26, 26], [74, 74]], 3: [[26, 26], [50, 50], [74, 74]], 4: [[26, 26], [74, 26], [26, 74], [74, 74]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]], 6: [[26, 24], [74, 24], [26, 50], [74, 50], [26, 76], [74, 76]],
}
const face = (v: number) => `<svg viewBox="0 0 100 100" aria-hidden="true">${PIPS[v].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10"/>`).join('')}</svg>`

export function generalaScreen(o: Table): GameScreen {
  const me = o.role, them: Role = me === 0 ? 1 : 0
  const now = () => performance.now()
  let drawn = nothing
  const sync = new Synced<Generala>(generalaRules.read(o.load()) ?? nothing, generalaRules, m => void o.send(m), () => { o.save(sync.state); render() }, () => o.state().route !== 'direct')
  const act = (next: Generala) => { if (next !== sync.state) sync.set(next, now()) }
  const mine = () => sync.state.g > 0 && sync.state.turn === me && !isOver(sync.state)

  const bar = gameBar(o, 'Generala')
  const say = h('p', { className: 'turn', role: 'status' })
  const totals = [h('b'), h('b')]
  const rows = CATS.map(cat => {
    const a = h('span', { className: 'val' }), b = h('span', { className: 'val' })
    const row = h('button', { type: 'button', className: 'cat', onclick: () => { if (mine()) act(choose(sync.state, cat)) } }, h('span', {}, t(('g_' + cat) as Key)), a, b)
    row.dataset.cat = cat
    return { cat, row, a, b }
  })
  const dice = [0, 1, 2, 3, 4].map(i => h('button', { type: 'button', className: 'die', onclick: () => { if (mine()) act(hold(sync.state, i)) } }))
  const hint = h('p', { className: 'muted small' })
  const go = h('button', { type: 'button', className: 'btn primary go', onclick: () => {
    if (isOver(sync.state)) act(newGame(Math.max(Date.now(), sync.state.g + 1), sync.state.first === 0 ? 1 : 0))
    else if (mine()) act(roll(sync.state))
  } })

  function render() {
    const s = sync.state, here = sync.present(now()), my = mine(), over = isOver(s)
    bar.refresh()
    const [a, b] = [total(s.cards[me]), total(s.cards[them])]
    say.textContent = s.g === 0 ? fill(t('gameWaiting'), o.peer, 'Generala')
      : over ? t(a > b ? 'youWin' : a < b ? 'youLose' : 'draw')
      : my ? t('yourTurn') : fill(t(here ? 'theirTurn' : 'theirTurnAway'), o.peer)
    say.classList.toggle('mine', my)
    totals[0].textContent = String(a); totals[1].textContent = String(b)
    for (const r of rows) {
      const now = my ? option(s, r.cat) : null, had = s.cards[me][r.cat], other = s.cards[them][r.cat]
      r.a.textContent = had !== null ? String(had) : now === null ? '' : now > 0 ? `+${now}` : t('crossOut')
      r.b.textContent = other === null ? '' : String(other)
      r.row.disabled = now === null
      r.row.classList.toggle('open', now !== null && now > 0)
      r.row.classList.toggle('zero', now === 0)
    }
    const rolled = s.roll > 0, fresh = s.g === drawn.g && s.n > drawn.n && rolled && (s.roll > drawn.roll || s.turn !== drawn.turn)
    dice.forEach((d, i) => {
      if (d.dataset.v !== String(s.dice[i])) { d.dataset.v = String(s.dice[i]); d.innerHTML = face(s.dice[i]) }
      const kept = rolled && s.held[i]
      d.disabled = !my || !rolled || s.roll >= 3
      d.classList.toggle('held', kept)
      d.classList.toggle('idle', !rolled)
      d.setAttribute('aria-label', `${s.dice[i]}`)
      d.setAttribute('aria-pressed', String(kept))
      if (fresh && !(kept && drawn.roll > 0)) { d.classList.remove('spin'); void d.offsetWidth; d.classList.add('spin') }
    })
    hint.textContent = over || !my ? '' : !rolled ? '' : s.roll >= 3 ? t('pickRow') : t('holdHint')
    const label = over ? t('playAgain') : `${t('roll')} ${Math.min(3, s.roll + 1)}/3`
    if (go.dataset.l !== label) { go.dataset.l = label; go.replaceChildren(icon(over ? RotateCcw : Dices, 20), label) }
    go.disabled = s.g === 0 || (!over && (!my || s.roll >= 3 || (rolled && s.held.every(Boolean))))
    drawn = s
  }

  const timer = setInterval(() => {
    const n = now()
    sync.tick(n)
    if (me === 0 && sync.state.g === 0 && sync.present(n)) act(newGame(Date.now(), Math.random() < 0.5 ? 0 : 1))
    render()
  }, 250)
  // Announce at once, so the other person sees the invitation.
  sync.tick(now())
  render()
  return {
    el: [bar.el, say, h('div', { className: 'card' }, h('div', { className: 'cat head' }, h('span'), h('span', {}, t('you')), h('span', {}, o.peer)), ...rows.map(r => r.row),
      h('div', { className: 'cat sum' }, h('span', {}, 'Total'), ...totals)), h('div', { className: 'tray' }, h('div', { className: 'dice' }, ...dice), hint, go)],
    receive: d => sync.receive(d, now()),
    stop() { clearInterval(timer); sync.leave() },
  }
}
