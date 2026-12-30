import { randomId, type Role } from '../net/crypto'
import { h } from '../ui/dom'
import { t } from '../ui/i18n'
import { endingFor, endVote } from './ending'
import { ballAt, clampPaddle, H, PADDLE, planeOf, PongCore, RADIUS, W } from './pong-core'
import { endModal, fill, gameBar, type GameScreen, type Table } from './screen'
import { nextGame, Synced, type Rules } from './sync'

const SEND_EVERY = 15
const GRAPH = 5000
/** The ball needs no shared state, but agreeing to end the match does: it must not get lost. */
interface Match { g: number }
const matchRules: Rules<Match> = {
  merge: (a, b) => (b.g > a.g ? b : a),
  digest: s => String(s.g),
  read: raw => { const g = (raw as Match)?.g; return Number.isSafeInteger(g) && g >= 0 ? { g } : null },
}

export function pongScreen(o: Table): GameScreen {
  const core = new PongCore(o.role, randomId(4))
  const flip = o.role === 1
  // Each player sees their own paddle at the bottom.
  const vx = (x: number) => (flip ? W - x : x)
  const vy = (y: number) => (flip ? H - y : y)

  const court = h('canvas', { className: 'court', tabIndex: 0, 'aria-label': 'Pong' })
  const graph = h('canvas', { className: 'graph', 'aria-hidden': 'true' })
  const score = h('p', { className: 'score', 'aria-live': 'polite' })
  const bar = gameBar(o, 'Pong', score)
  const match = new Synced<Match>({ g: 0 }, matchRules, { others: o.others, relayed: o.relayed, send: (to, m) => void o.send(to, m) }, () => {},
    endingFor(o, { g: 0 }, s => ({ g: s.g, players: ['0', '1'], over: !!core.flight?.over })))
  const vote = endVote(o, match, bar.el)
  const num = (label: string) => { const b = h('b', {}, '–'); return [h('div', {}, h('span', {}, label), b), b] as const }
  const [rttBox, rtt] = num(t('delay')), [jitBox, jit] = num(t('jitter')), [lossBox, loss] = num(t('loss'))
  const note = h('p', { className: 'note', role: 'status' })
  const end = endModal(o, () => { core.again(performance.now()); end.hide() })
  const stage = h('div', { className: 'stage' }, court, h('div', { className: 'over' }, note))
  const el = [
    bar.el,
    stage,
    h('section', { className: 'lag', 'aria-label': t('delay') }, h('div', { className: 'nums' }, rttBox, jitBox, lossBox), graph,
      h('p', { className: 'muted small' }, h('i', { className: 'ghost-key' }), t('echoHint'))),
  ]

  // ── Input ─────────────────────────────────────────────────
  const point = (e: PointerEvent) => {
    const r = court.getBoundingClientRect()
    core.paddle = clampPaddle(vx(((e.clientX - r.left) / r.width) * W))
  }
  const keys = new Set<string>()
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    if (e.type === 'keydown') keys.add(e.key); else keys.delete(e.key)
  }
  stage.addEventListener('pointerdown', point)
  stage.addEventListener('pointermove', point)
  window.addEventListener('keydown', key)
  window.addEventListener('keyup', key)

  // ── Drawing ───────────────────────────────────────────────
  let ink = '', soft = '', accent = '', panel = '', colorsAt = -1e9
  const colors = (now: number) => {
    if (now - colorsAt < 1000) return
    colorsAt = now
    const c = getComputedStyle(court)
    ink = c.getPropertyValue('--ink'); soft = c.getPropertyValue('--edge'); accent = c.getPropertyValue('--string'); panel = c.getPropertyValue('--muted')
  }
  const surface = (c: HTMLCanvasElement) => {
    const dpr = Math.min(3, devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), hh = Math.round(c.clientHeight * dpr)
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh }
    return c.getContext('2d')!
  }

  let peerX = W / 2, echoX = W / 2, errX = 0, errY = 0, shown = { x: W / 2, y: H / 2 }, seenFlight = 0
  let lastFrame = performance.now(), lastSent = 0, lastNums = 0, frame = 0

  const draw = (now: number, dt: number) => {
    const g = surface(court), k = court.width / W
    const ease = 1 - Math.exp(-dt / 25)
    peerX += (core.peerPaddle - peerX) * ease
    echoX += (core.echo - echoX) * ease
    g.setTransform(k, 0, 0, k, 0, 0)
    g.clearRect(0, 0, W, H)
    g.strokeStyle = soft; g.lineWidth = 0.7; g.setLineDash([2, 3])
    g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); g.setLineDash([])

    const can = (x: number, role: Role, style: 'solid' | 'ghost') => {
      const y = vy(planeOf(role) + (role === 0 ? RADIUS : -RADIUS)), top = y > H / 2 ? y : y - 4
      g.beginPath(); g.roundRect(vx(x) - PADDLE / 2, top, PADDLE, 4, 1.4)
      if (style === 'solid') { g.fillStyle = ink; g.fill() } else { g.strokeStyle = accent; g.lineWidth = 0.7; g.stroke() }
    }
    can(peerX, o.role === 0 ? 1 : 0, 'solid')
    can(core.paddle, o.role, 'solid')
    if (core.ready(now)) can(echoX, o.role, 'ghost')

    const f = core.flight
    if (f && !f.over && core.ready(now)) {
      const time = core.shared(now), at = ballAt(f, time)
      if (f.n !== seenFlight) {
        // News of a hit arrives late, so the ball is already further on. Glide there instead of jumping.
        const glide = time >= f.t && seenFlight > 0
        errX = glide ? shown.x - at.x : 0; errY = glide ? shown.y - at.y : 0
        seenFlight = f.n
      }
      const fade = Math.exp(-dt / 70); errX *= fade; errY *= fade
      shown = { x: at.x + errX, y: at.y + errY }
      const waiting = time < f.t
      g.globalAlpha = waiting ? 0.35 + 0.65 * Math.abs(Math.sin(time / 160)) : 1
      g.fillStyle = accent; g.beginPath(); g.arc(vx(shown.x), vy(shown.y), RADIUS, 0, 7); g.fill(); g.globalAlpha = 1
    }
  }

  const drawGraph = (now: number) => {
    const g = surface(graph), w = graph.width, hh = graph.height, pts = core.history
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, hh)
    const top = Math.max(50, ...pts.map(p => p.rtt)) * 1.15, px = hh / graph.clientHeight
    g.strokeStyle = soft; g.lineWidth = px; g.fillStyle = panel; g.font = `${11 * px}px system-ui`
    for (const ms of [top > 400 ? 200 : top > 150 ? 100 : 25]) {
      const y = hh - (ms / top) * hh
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText(`${ms} ms`, 2 * px, y - 3 * px)
    }
    g.strokeStyle = accent; g.lineWidth = 1.6 * px; g.lineJoin = 'round'; g.beginPath()
    pts.forEach((p, i) => {
      const x = w - ((now - p.at) / GRAPH) * w, y = hh - (p.rtt / top) * hh
      // A gap in the line is a gap in the data.
      if (i && p.at - pts[i - 1].at < 250) g.lineTo(x, y); else g.moveTo(x, y)
    })
    g.stroke()
  }

  const words = (now: number) => {
    const s = core.stats(now), here = core.present(now), f = core.flight
    rtt.textContent = here && s.rtt !== null ? `${Math.round(s.rtt)} ms` : '–'
    jit.textContent = here ? `${s.jitter.toFixed(1)} ms` : '–'
    loss.textContent = here ? `${(s.loss * 100).toFixed(s.loss > 0 && s.loss < 0.1 ? 1 : 0)}%` : '–'
    const mine = f?.score[o.role] ?? 0, theirs = f?.score[o.role === 0 ? 1 : 0] ?? 0
    const text = `${mine} : ${theirs}`
    if (score.textContent !== text) score.textContent = text
    const st = o.state()
    let say = ''
    if (st.route !== 'direct') say = t('pongDirect')
    else if (!here) say = fill(t('gameWaiting'), o.peer, 'Pong')
    else if (f?.over) say = core.wantsAgain ? t('pongRestarting') : t(mine > theirs ? 'youWin' : 'youLose')
    if (note.textContent !== say) note.textContent = say
    if (f?.over && !core.wantsAgain) {
      const won = mine > theirs, them = o.others()[0], rows: [string, string][] = [[t('you'), String(mine)], [o.peer, String(theirs)]]
      end.show(f.n, t(won ? 'youWin' : 'youLose'), won ? rows : rows.reverse(), [won ? o.me : them], here ? [them] : [])
    } else end.hide()
    stage.classList.toggle('dim', !!say)
    bar.refresh()
  }

  const loop = () => {
    const now = performance.now(), dt = Math.min(100, now - lastFrame)
    lastFrame = now
    const dir = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)
    if (dir) core.paddle = clampPaddle(core.paddle + dir * (flip ? -1 : 1) * dt * 0.13)
    if (core.step(now) === 'hit') navigator.vibrate?.(8)
    // Screens can run at 120 Hz; the line does not need that many packets.
    if (now - lastSent >= SEND_EVERY - 2) { lastSent = now; o.sendFast(core.packet(now)) }
    colors(now)
    draw(now, dt)
    if (now - lastNums > 200) {
      lastNums = now
      if (o.state().route === 'direct') {
        match.tick(now)
        if (o.role === 0 && match.state.g === 0 && match.here(now).length) match.set({ g: nextGame(match.last) }, now)
      }
      words(now); drawGraph(now)
    }
    frame = requestAnimationFrame(loop)
  }
  frame = requestAnimationFrame(loop)

  return {
    el,
    receive(from: string, d: unknown) {
      if (typeof (d as { h?: unknown })?.h === 'string') match.receive(from, d, performance.now()); else core.receive(d, performance.now())
    },
    stop() {
      cancelAnimationFrame(frame)
      vote.stop()
      end.hide()
      match.leave()
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
    },
  }
}
