import { Play } from 'lucide'
import { h, icon } from '../ui/dom'
import { t } from '../ui/i18n'
import { endingFor, endVote } from './ending'
import { endModal, fill, gameBar, type GameScreen, type Table } from './screen'
import { board, CELLS, newShapes, noShapes, scoreOf, settled, shapesOver, SHAPES, ShapesPlayer, shapesRules, winnerOf, type Shapes } from './shapes-core'
import { nextGame, Synced } from './sync'

const draw = (shape: number) => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SHAPES[shape]}"/></svg>`
const secs = (ms: number) => `${(ms / 1000).toFixed(2)} s`

export function shapesScreen(o: Table): GameScreen {
  const player = new ShapesPlayer(o.me)
  const sync = new Synced<Shapes>(shapesRules.read(o.load()) ?? noShapes, shapesRules,
    { others: o.others, relayed: o.relayed, send: (to, m) => void o.send(to, m) }, () => { o.save(sync.state); render() },
    endingFor(o, noShapes, s => ({ g: s.g, players: s.players, over: s.g > 0 && shapesOver(s) })))
  const now = () => performance.now()
  const seat = () => sync.state.players.indexOf(o.me)
  const name = (id: string) => (id === o.me ? t('you') : o.nameOf(id))
  const start = () => sync.set(newShapes(nextGame(sync.last), o.group ? [o.me, ...sync.here(now())].sort() : ['0', '1']), now())
  const canStart = () => {
    const s = sync.state, here = sync.here(now())
    if (player.phase === 'over') return false
    return o.group && here.length > 0 && (s.g === 0 || !s.players.some(p => p !== o.me && here.includes(p)))
  }

  const score = h('p', { className: 'score', 'aria-live': 'polite' })
  const bar = gameBar(o, t('shapes'), o.group ? undefined : score)
  const vote = endVote(o, sync, bar.el)
  const target = h('div', { className: 'target', role: 'img' }), say = h('p', { className: 'note', role: 'status' }), times = h('p', { className: 'muted times' })
  const again = h('button', { type: 'button', className: 'btn primary', hidden: true, onclick: start }, icon(Play, 18), t('start'))
  const end = endModal(o, start)
  const board6 = h('ul', { className: 'chips', hidden: true })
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
    const s = sync.state, n = now(), here = sync.here(n), points = scoreOf(s), me = seat(), phase = player.phase
    bar.refresh()
    const them = me === 0 ? 1 : 0, text = `${points[me] ?? 0} : ${points[them] ?? 0}`
    if (score.textContent !== text) score.textContent = text
    if (o.group) {
      const chips = JSON.stringify([s.players, points, here])
      board6.hidden = !s.g
      if (board6.dataset.k !== chips) {
        board6.dataset.k = chips
        board6.replaceChildren(...s.players.map((p, i) => h('li', { className: p === o.me ? 'me' : here.includes(p) ? '' : 'off' }, h('span', {}, name(p)), h('b', {}, String(points[i])))))
      }
    }
    again.hidden = !canStart()
    const [line, detail] = words(s, here, points, me)
    if (line !== null && say.textContent !== line) say.textContent = line
    if (times.textContent !== detail) times.textContent = detail
    if (phase === 'over') {
      const best = Math.max(...points), order = s.players.map((p, i) => ({ p, n: points[i] })).sort((a, b) => b.n - a.n)
      end.show(s.g, line ?? '', order.map(x => [name(x.p), String(x.n)]), order.filter(x => x.n === best).map(x => x.p), here)
    } else end.hide()
  }

  function words(s: Shapes, here: string[], points: number[], me: number): [string | null, string] {
    const phase = player.phase, alone = fill(t(o.group ? 'gameWaitingAny' : 'gameWaiting'), o.peer, t('shapes'))
    if (phase === 'live') return [player.penalty ? null : t('tapShape'), '']
    if (phase === 'ready') return [t('getReady'), '']
    if (s.g === 0 || (o.group && phase !== 'over' && canStart())) return [here.length ? fill(t('ready'), here.map(o.nameOf).join(', ')) : alone, '']
    if (phase === 'over') {
      const top = points.indexOf(Math.max(...points))
      return [top === me ? t('youWin') : s.players.length === 2 ? t('youLose') : fill(t('theyWin'), name(s.players[top])), '']
    }
    if (phase === 'watching') return [t('watching'), '']
    const last = s.log[me].length - 1
    if (last < 0) return [here.length ? t('getReady') : alone, '']
    const won = winnerOf(s, last), missing = s.players.filter((p, i) => s.log[i][last] === undefined && p !== o.me)
    const show = (v: number | undefined) => (v === undefined ? '…' : v < 0 ? '–' : secs(v))
    const detail = s.players.length === 2
      ? `${t('you')} ${show(s.log[me][last])}  ·  ${o.nameOf(s.players[me === 0 ? 1 : 0])} ${show(s.log[me === 0 ? 1 : 0][last])}`
      : typeof won === 'number' ? secs(s.log[won][last]) : show(s.log[me][last])
    if (!settled(s, last)) return [here.length ? fill(t('waitTime'), missing.map(o.nameOf).join(', ')) : alone, detail]
    return [won === 'tie' ? t('draw') : won === me ? t('youFirst') : fill(t('theyFirst'), name(s.players[won as number])), detail]
  }

  let frame = 0, ticked = 0
  const loop = () => {
    const n = now(), before = player.phase
    if (n - ticked > 200) {
      ticked = n
      sync.tick(n)
      if (!o.group && o.me === '0' && sync.state.g === 0 && sync.here(n).length) start()
      render()
    }
    const next = player.step(sync.state, id => sync.present(id, n), n)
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
    el: [bar.el, h('div', { className: 'ask' }, target, h('div', {}, say, times), board6, again), h('div', { className: 'cells' }, ...cells), h('p', { className: 'muted small foot' }, t('shapesFair'))],
    receive: (from, d) => sync.receive(from, d, now()),
    stop() { cancelAnimationFrame(frame); vote.stop(); end.hide(); sync.leave() },
  }
}
