import { Eraser, Trash2, Undo2 } from 'lucide'
import { h, icon, iconButton } from '../ui/dom'
import { t } from '../ui/i18n'
import { CLEAR, MOST, PEN, Reader, SIDE, UNDO, type Item } from './ink'

/** The sheet looks the same on every phone, whatever its theme. */
const PAPER = '#fdfcf7', COLORS = ['#1d1d1f', '#d03a2b', '#2563c9', '#2c8a43', '#f0b429', '#8a5a33'], WIDTHS = [9, 28], RUBBER = 60
const ERASE = COLORS.length * WIDTHS.length

/** Draws a log. Finished strokes are kept as a picture, so a long drawing costs no more than a short one. */
export class Painter {
  readonly el = h('canvas', { className: 'paper' })
  private base = document.createElement('canvas')
  private reader = new Reader()
  private log: number[] = []
  private baked = 0
  private redone = 0
  private drawn = -1

  /** `to`: how much of the log to show. */
  paint(log: number[], to = log.length) {
    if (log !== this.log || to < this.reader.at) { this.log = log; this.reader = new Reader(); this.baked = this.redone = 0; this.drawn = -1 }
    const px = Math.round(this.el.clientWidth * Math.min(3, devicePixelRatio || 1))
    if (!px) return
    if (this.el.width !== px) { this.el.width = this.el.height = this.base.width = this.base.height = px; this.baked = 0; this.drawn = -1 }
    if (this.drawn === to) return
    this.drawn = to
    this.reader.read(log, to)
    if (this.reader.redone !== this.redone) { this.redone = this.reader.redone; this.baked = 0 }
    const { items } = this.reader, base = this.base.getContext('2d')!, g = this.el.getContext('2d')!
    base.setTransform(px / SIDE, 0, 0, px / SIDE, 0, 0)
    if (!this.baked) this.item(base, null)
    for (; this.baked < items.length - 1; this.baked++) this.item(base, items[this.baked])
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.drawImage(this.base, 0, 0)
    g.setTransform(px / SIDE, 0, 0, px / SIDE, 0, 0)
    if (items.length) this.item(g, items[items.length - 1])
  }

  private item(g: CanvasRenderingContext2D, item: Item) {
    if (!item) { g.fillStyle = PAPER; g.fillRect(0, 0, SIDE, SIDE); return }
    const { style, xy } = item, last = xy.length - (xy.length % 2) - 2
    if (last < 0) return
    g.strokeStyle = style >= ERASE ? PAPER : COLORS[Math.floor(style / WIDTHS.length)]
    g.lineWidth = style >= ERASE ? RUBBER : WIDTHS[style % WIDTHS.length]
    g.lineCap = g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(xy[0], xy[1])
    for (let i = 2; i < last; i += 2) g.quadraticCurveTo(xy[i], xy[i + 1], (xy[i] + xy[i + 2]) / 2, (xy[i + 1] + xy[i + 3]) / 2)
    // A dot is a line of almost no length.
    g.lineTo(xy[last] + (last ? 0 : 0.1), xy[last + 1])
    g.stroke()
  }
}

/** Fingers and tools. Writes on the log it is given while `log()` returns one. */
export function pad(painter: Painter, log: () => number[] | null, changed: (strokeEnded: boolean) => void) {
  const c = painter.el
  let color = 0, width = 0, rubber = false, finger: number | null = null, into: number[] | null = null, x = 0, y = 0
  const add = (...v: number[]) => { const l = log(); if (l && l.length < MOST) { l.push(...v); return true } return false }
  const point = (e: PointerEvent, r: DOMRect, first = false) => {
    const nx = Math.round(Math.max(0, Math.min(SIDE, ((e.clientX - r.left) / r.width) * SIDE))), ny = Math.round(Math.max(0, Math.min(SIDE, ((e.clientY - r.top) / r.height) * SIDE)))
    if (!first && Math.hypot(nx - x, ny - y) < 6) return
    if (add(nx, ny)) { x = nx; y = ny }
  }
  const end = (e: PointerEvent) => { if (e.pointerId === finger) { finger = null; if (into && into === log()) changed(true) } }
  c.addEventListener('pointerdown', e => {
    if (finger !== null || !log() || e.button > 0) return
    e.preventDefault()
    finger = e.pointerId; into = log()
    c.setPointerCapture(e.pointerId)
    if (add(PEN, rubber ? ERASE : color * WIDTHS.length + width)) point(e, c.getBoundingClientRect(), true)
    changed(false)
  })
  c.addEventListener('pointermove', e => {
    // A stroke that began in one turn never goes on in the next.
    if (e.pointerId !== finger || log() !== into) return
    const r = c.getBoundingClientRect(), all = e.getCoalescedEvents?.() ?? []
    for (const p of all.length ? all : [e]) point(p, r)
    changed(false)
  })
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end); c.addEventListener('lostpointercapture', end)

  const inks = COLORS.map((value, i) => {
    const b = h('button', { type: 'button', className: 'ink', 'aria-label': `${t('dColor')} ${i + 1}`, onclick: () => { color = i; rubber = false; mark() } })
    b.style.setProperty('--c', value)
    return b
  })
  const thick = h('button', { type: 'button', className: 'icon-btn thick', 'aria-label': t('dThick'), title: t('dThick'), onclick: () => { width = 1 - width; rubber = false; mark() } }, h('i'))
  const eraser = h('button', { type: 'button', className: 'icon-btn eraser', 'aria-label': t('dEraser'), title: t('dEraser'), onclick: () => { rubber = !rubber; mark() } }, icon(Eraser))
  const once = (v: number) => () => { if (finger === null && log()?.length && add(v)) changed(true) }
  const mark = () => {
    inks.forEach((b, i) => b.setAttribute('aria-pressed', String(!rubber && i === color)))
    thick.setAttribute('aria-pressed', String(width === 1)); eraser.setAttribute('aria-pressed', String(rubber))
  }
  mark()
  return {
    tools: h('div', { className: 'tools' }, h('div', { className: 'inks' }, ...inks), h('div', { className: 'acts' }, thick, eraser, iconButton(Undo2, t('dUndo'), once(UNDO), 'undo'), iconButton(Trash2, t('dClear'), once(CLEAR), 'clear'))),
    /** Each new sheet starts with a plain pen. */
    reset() { color = width = 0; rubber = false; finger = null; mark() },
  }
}

export function options(name: string, legend: string, values: number[], onpick: (v: number) => void, words = values.map(String)) {
  const inputs = values.map(v => h('input', { type: 'radio', name, value: String(v), onchange: () => onpick(v) }))
  return { el: h('fieldset', { className: 'pick' }, h('legend', {}, legend), ...values.map((v, i) => h('label', {}, inputs[i], h('span', {}, words[i])))), show(v: number) { inputs.forEach((x, i) => { x.checked = values[i] === v }) } }
}
export const levelNames = () => [t('dEasy'), t('dMedium'), t('dHard')]
