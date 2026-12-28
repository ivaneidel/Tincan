import { h } from '../ui/dom'
import { t, type Key } from '../ui/i18n'
import type { Sign } from './truco-core'

/** Little faces, 40 x 40. `eyes` and `mouth` are what tells them apart. */
const EYES = '<circle class="dot" cx="14" cy="17" r="2.4"/><circle class="dot" cx="26" cy="17" r="2.4"/>'
const SMILE = '<path d="M14 27Q20 31 26 27"/>'
const DRAW: Record<Sign, string> = {
  brows: `${EYES}<path d="M9 10Q14 5 18 9M22 9Q26 5 31 10"/><path d="M15 27H25"/>`,
  wink: `<circle class="dot" cx="14" cy="17" r="2.4"/><path d="M22 18Q26 14 30 18"/>${SMILE}`,
  right: `${EYES}<path d="M20 28H27Q31 28 32 23"/>`,
  left: `${EYES}<path d="M20 28H13Q9 28 8 23"/>`,
  bite: `${EYES}<path d="M12 26Q20 33 28 26Z"/><path class="tooth" d="M16 26.6V29.6H24V26.6"/>`,
  kiss: `<path d="M10 17Q14 14 18 17M22 17Q26 14 30 17"/><path d="M19 23Q24 24.500 20 27Q24 29.500 19 31"/>`,
  open: `${EYES}<ellipse class="dot" cx="20" cy="28" rx="4.500" ry="5"/>`,
  nose: `<path d="M10 16L17 18.500M30 16L23 18.500"/><path d="M17 20L20 23L23 20M17 23.500L20 26.500L23 23.500"/><path d="M15 31H25"/>`,
  blind: `<path d="M10 17Q14 20 18 17M22 17Q26 20 30 17"/><path d="M15 29Q20 26 25 29"/>`,
}

export function drawSigns(signs: Sign[]): HTMLElement {
  return h('span', { className: 'signs' }, ...signs.map(s => {
    const face = h('span', { role: 'img', 'aria-label': t(('sign_' + s) as Key), title: t(('sign_' + s) as Key) })
    face.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle class="skin" cx="20" cy="20" r="18"/>${DRAW[s]}</svg>`
    face.dataset.sign = s
    return face
  }))
}
