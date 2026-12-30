import { ArrowLeft, Check, Play, RotateCcw } from 'lucide'
import { h, icon, iconButton } from '../ui/dom'
import { prefs, t } from '../ui/i18n'
import { LEVELS, MEDIUM } from './doodle-core'
import { levelNames, options, pad, Painter } from './pad'
import type { Alone, GameScreen } from './screen'
import { choices, type Word } from './words'

export const LIMIT = 30, COUNTS = [3, 5, 10]
interface Kept { count?: number; level?: number; used?: string[] }
/** A word that ran out of time counts as the whole limit. */
export const average = (times: number[]) => (times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0)
const secs = (v: number) => `${v.toFixed(1)} s`

/** Drawing against the clock: one word, half a minute, and you say when it is done. */
export function doodleSolo(o: Alone): GameScreen {
  const now = () => performance.now(), kept = (o.load() ?? {}) as Kept
  let used = Array.isArray(kept.used) ? kept.used : [], count = COUNTS.includes(kept.count!) ? kept.count! : 5, level = LEVELS.includes(kept.level!) ? kept.level! : MEDIUM
  const save = () => o.save({ count, level, used } satisfies Kept)
  let phase: 'start' | 'ready' | 'draw' | 'end' = 'start', word: Word | null = null, since = 0, ink: number[] = []
  let done: { word: Word; time: number; late: boolean }[] = []

  const painter = new Painter(), tools = pad(painter, () => (phase === 'draw' ? ink : null), () => { finished.disabled = !ink.length })
  const say = h('p', { className: 'say', role: 'status' }), info = h('p', { className: 'muted small' }), clock = h('b', { className: 'clock' })
  const pickCount = options('count', t('dsCount'), COUNTS, v => { count = v; save() }), pickLevel = options('level', t('dLevel'), LEVELS, v => { level = v; save() }, levelNames())
  const begin = () => { done = []; next() }
  const lobby = h('div', { className: 'lobby' }, h('p', {}, t('dsText')), pickLevel.el, pickCount.el, h('button', { type: 'button', className: 'btn primary start', onclick: begin }, icon(Play, 18), t('start')))
  const stage = h('div', { className: 'sheet' }, painter.el)
  const go = h('button', { type: 'button', className: 'btn primary reveal', onclick: () => reveal() }, icon(Play, 18), t('dsShow'))
  const finished = h('button', { type: 'button', className: 'btn primary done', onclick: () => stop(false) }, icon(Check, 18), t('dsDone'))
  const list = h('ol', { className: 'ranking' }), result = h('div', { className: 'lobby result' }, list, h('button', { type: 'button', className: 'btn primary again', onclick: () => { phase = 'start'; render() } }, icon(RotateCcw, 18), t('playAgain')))

  function next() {
    word = choices(level, used)[0]
    phase = 'ready'
    render()
  }
  function reveal() {
    used = [...used, word!.en].slice(-150); save()
    ink = []; tools.reset(); finished.disabled = true
    phase = 'draw'; since = now()
    render()
  }
  function stop(late: boolean) {
    if (phase !== 'draw') return
    done.push({ word: word!, time: late ? LIMIT : Math.min(LIMIT, (now() - since) / 1000), late })
    if (done.length >= count) { phase = 'end'; render() } else next()
  }
  function render() {
    const last = done[done.length - 1]
    lobby.hidden = phase !== 'start'; result.hidden = phase !== 'end'; stage.hidden = phase === 'start' || phase === 'end'
    go.hidden = phase !== 'ready'; tools.tools.hidden = finished.hidden = clock.hidden = phase !== 'draw'
    pickCount.show(count); pickLevel.show(level)
    say.textContent = phase === 'start' ? '' : phase === 'draw' ? t('dDraw').replace('{word}', word![prefs.lang]) : phase === 'end' ? t('dsAvg').replace('{n}', secs(average(done.map(d => d.time))))
      : last ? `${last.late ? t('dsLate') : secs(last.time)}` : t('getReady')
    info.textContent = phase === 'start' ? '' : phase === 'end' ? t('dsInTime').replace('{n}', String(done.filter(d => !d.late).length)).replace('{total}', String(done.length))
      : t('dCount').replace('{n}', String(done.length + 1)).replace('{total}', String(count))
    if (phase === 'end') list.replaceChildren(...done.map(d => h('li', {}, h('span', {}, d.word[prefs.lang]), h('b', {}, d.late ? t('dsLate') : secs(d.time)))))
  }
  let frame = 0
  const loop = () => {
    if (phase === 'draw') {
      const left = LIMIT - (now() - since) / 1000, v = String(Math.max(0, Math.ceil(left)))
      if (clock.textContent !== v) { clock.textContent = v; clock.classList.toggle('soon', left <= 10) }
      if (left <= 0) stop(true)
    }
    painter.paint(ink)
    frame = requestAnimationFrame(loop)
  }
  render()
  frame = requestAnimationFrame(loop)
  return {
    el: [h('header', { className: 'bar' }, iconButton(ArrowLeft, t('back'), o.leave, 'back'), h('h1', {}, t('doodle'))), h('div', { className: 'about' }, h('div', {}, say, info), clock), lobby, result, stage, h('div', { className: 'foot-area' }, tools.tools, go, finished)],
    receive() {},
    stop() { cancelAnimationFrame(frame) },
  }
}
