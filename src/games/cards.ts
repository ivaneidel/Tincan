import { h } from '../ui/dom'
import { numberOf, SUITS, suitOf } from './truco-core'

const DRAW: Record<(typeof SUITS)[number], string> = {
  oro: '<circle cx="50" cy="50" r="43"/><circle class="cut" cx="50" cy="50" r="31"/><path class="cut" d="M50 26l6 16 17 1-13 11 4 17-14-9-14 9 4-17-13-11 17-1z"/>',
  copa: '<path d="M16 12H84C84 42 74 57 57 62V74H74V88H26V74H43V62C26 57 16 42 16 12Z"/><path class="cut" d="M27 24H73"/>',
  espada: '<path d="M50 3L61 17V60H80V70H57V88A7 7 0 0 1 43 88V70H20V60H39V17Z"/><path class="cut" d="M50 16V58"/>',
  basto: '<path d="M50 5C67 4 74 20 67 33C77 39 74 53 64 55L59 93H41L36 55C26 53 23 39 33 33C26 20 33 4 50 5Z"/><path class="cut" d="M43 26l7 6M59 40l-8 5M44 58l6 4"/>',
}
/** Breaks in the frame, the traditional way to tell suits apart without fanning the cards. */
const BREAKS = { oro: 0, copa: 1, espada: 2, basto: 3 }

/** `null` draws the back. */
export function drawCard(card: number | null, tag: 'span' | 'button' = 'span'): HTMLElement {
  if (card === null) return h(tag, { className: 'naipe back', 'aria-hidden': 'true' })
  const suit = SUITS[suitOf(card)], n = numberOf(card), gaps = BREAKS[suit]
  const el = h(tag, { className: `naipe ${suit}`, 'aria-label': `${n} de ${suit}`, ...(tag === 'button' ? { type: 'button' } : { role: 'img' }) })
  const line = Array.from({ length: gaps + 1 }, () => '<i></i>').join('')
  el.innerHTML = `<b>${n}</b><span class="pinta">${line}</span><svg viewBox="0 0 100 100" aria-hidden="true">${DRAW[suit]}</svg><span class="pinta low">${line}</span><b class="low">${n}</b>`
  el.dataset.card = String(card)
  return el
}

/** Score as matchsticks: four sides and a diagonal make five, and the line parts malas from buenas. */
export function matches(points: number): HTMLElement {
  const five = (n: number) => `<svg viewBox="0 0 24 24" class="${n ? '' : 'none'}">${['M4 3V21', 'M3 4H21', 'M20 3V21', 'M3 20H21', 'M5 19L19 5'].slice(0, n).map(d => `<path d="${d}"/>`).join('')}</svg>`
  const el = h('span', { className: 'fosforos', 'aria-hidden': 'true' })
  el.innerHTML = [0, 1, 2, 3, 4, 5].map(i => (i === 3 ? '<i></i>' : '') + five(Math.max(0, Math.min(5, points - i * 5)))).join('')
  return el
}
