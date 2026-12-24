import { RotateCcw } from 'lucide'
import type { Role } from '../net/crypto'
import { h, icon } from '../ui/dom'
import { t } from '../ui/i18n'
import { fill, gameBar, type GameScreen, type Table } from './screen'
import { board, CELLS, noShapes, scoreOf, SHAPES, ShapesPlayer, shapesRules, winnerOf, type Shapes } from './shapes-core'
import { Synced } from './sync'

const draw = (shape: number) => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SHAPES[shape]}"/></svg>`
const secs = (ms: number) => `${(ms / 1000).toFixed(2)} s`

export function shapesScreen(o: Table): GameScreen {
  const me = o.role, them: Role = me === 0 ? 1 : 0
  const player = new ShapesPlayer(me)
  const sync = new Synced<Shapes>(shapesRules.read(o.load()) ?? noShapes, shapesRules, m => void o.send(m), () => { o.save(sync.state); render() }, () => o.state().route !== 'direct')
  const now = () => performance.now()

  const score = h('p', { className: 'score', 'aria-live': 'polite' })
  const bar = gameBar(o, t('shapes'), score)
  const target = h('div', { className: 'target', role: 'img' }), say = h('p', { className: 'note', role: 'status' }), times = h('p', { className: 'muted times' })
  const again = h('button', { type: 'button', className: 'btn primary', hidden: true, onclick: () => sync.set({ g: Math.max(Date.now(), sync.state.g + 1), log: [[], []] }, now()) }, icon(RotateCcw, 18), t('playAgain'))
  const cells = Array.from({ length: CELLS }, (_, i) => {
    const b = h('button', { type: 'button', className: 'cell', 'aria-label': String(i + 1) })
    b.addEventListener('pointerdown', e => { e.preventDefault(); tap(i, e.timeStamp) })
    // Keyboard and assistive technology arrive as a click without a pointer.
    b.addEventListener('click', e => { if (e.detail === 0) tap(i, now()) })
    return b
  })

  function tap(i: number, at: number) {
    const r = player.tap(sync.state, i, at)
    if (r === 'wrong') {
      cells[i].classList.remove('wrong'); void cells[i].offsetWidth; cells[i].classList.add('wrong')
      navigator.vibrate?.(40)
      say.textContent = t('wrongShape')
    } else if (r) sync.set(r, now())
  }

  let shownRound = ''
  function paint(visible: boolean) {
    const key = visible ? `${sync.state.g}.${player.current}` : ''
    if (key === shownRound) return
    shownRound = key
    const b = visible ? board(sync.state.g, player.current) : null
    target.innerHTML = b ? draw(b.cells[b.target].shape) : ''
    cells.forEach((c, i) => {
      c.className = 'cell' + (b ? ` c${b.cells[i].color}` : '')
      c.innerHTML = b ? draw(b.cells[i].shape) : ''
      c.style.setProperty('--tilt', b ? b.cells[i].tilt + 'deg' : '0deg')
    })
  }

  function render() {
    const s = sync.state, n = now(), here = sync.present(n), points = scoreOf(s)
    bar.refresh()
    score.textContent = `${points[me]} : ${points[them]}`
    const last = s.log[me].length - 1, phase = player.phase
    again.hidden = phase !== 'over'
    times.textContent = ''
    if (phase === 'live') { if (!player.penalty) say.textContent = t('tapShape'); return }
    if (phase === 'ready') { say.textContent = t('getReady'); return }
    if (phase === 'over') say.textContent = t(points[me] > points[them] ? 'youWin' : 'youLose')
    else if (s.g === 0 || (!here && last < 0)) { say.textContent = fill(t('gameWaiting'), o.peer, t('shapes')); return }
    if (last < 0) return
    const mine = s.log[me][last], theirs = s.log[them][last], won = winnerOf(s, last)
    if (phase !== 'over') say.textContent = won === null ? fill(t(here ? 'waitTime' : 'gameWaiting'), o.peer, t('shapes')) : won === 'tie' ? t('draw') : won === me ? t('youFirst') : fill(t('theyFirst'), o.peer)
    const show = (v: number | undefined) => (v === undefined ? '…' : v < 0 ? '–' : secs(v))
    times.textContent = `${t('you')} ${show(mine)}  ·  ${o.peer} ${show(theirs)}`
  }

  let frame = 0, ticked = 0
  const loop = () => {
    const n = now(), before = player.phase
    if (n - ticked > 200) {
      ticked = n
      sync.tick(n)
      if (me === 0 && sync.state.g === 0 && sync.present(n)) sync.set({ g: Date.now(), log: [[], []] }, n)
      render()
    }
    const next = player.step(sync.state, sync.present(n), n)
    if (next) sync.set(next, n)
    if (player.due(sync.state, n)) {
      paint(true)
      // The clock starts with the frame after the drawing, when it can really be seen.
      player.shown(n)
      requestAnimationFrame(at => { if (player.phase === 'live') player.shown(at) })
    }
    if (player.phase === 'result' && shownRound) cells.forEach((c, i) => c.classList.toggle('right', i === board(sync.state.g, player.current).target))
    if (player.phase === 'ready' || player.phase === 'waiting') paint(false)
    if (player.phase !== before) render()
    frame = requestAnimationFrame(loop)
  }
  sync.tick(now())
  frame = requestAnimationFrame(loop)
  return {
    el: [bar.el, h('div', { className: 'ask' }, target, h('div', {}, say, times), again), h('div', { className: 'cells' }, ...cells), h('p', { className: 'muted small foot' }, t('shapesFair'))],
    receive: d => sync.receive(d, now()),
    stop() { cancelAnimationFrame(frame); sync.leave() },
  }
}
