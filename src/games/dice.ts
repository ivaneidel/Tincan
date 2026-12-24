import { h } from '../ui/dom'

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]], 2: [[26, 26], [74, 74]], 3: [[26, 26], [50, 50], [74, 74]], 4: [[26, 26], [74, 26], [26, 74], [74, 74]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]], 6: [[26, 24], [74, 24], [26, 50], [74, 50], [26, 76], [74, 76]],
}
/** Turn of the cube, around x and y, that brings each number to the front. Opposite faces add up to 7. */
const FRONT: Record<number, [number, number]> = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] }

export interface Die { el: HTMLButtonElement; show(value: number): void; roll(value: number, place: number): void }

/** A real cube. Rolling always adds whole turns on both axes, so a repeated number is seen to roll too. */
export function die(onclick: () => void): Die {
  const cube = h('span', { className: 'cube' })
  cube.innerHTML = [1, 2, 3, 4, 5, 6].map(v =>
    `<span class="face f${v}" data-face="${v}"><svg viewBox="0 0 100 100" aria-hidden="true">${PIPS[v].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9.5"/>`).join('')}</svg></span>`).join('')
  const el = h('button', { type: 'button', className: 'die', onclick }, cube)
  let x = 0, y = 0
  const turn = (value: number, turnsX: number, turnsY: number, ms: number) => {
    const to = (now: number, rest: number, turns: number) => (Math.round((now - rest) / 360) + turns) * 360 + rest
    x = to(x, FRONT[value][0], turnsX)
    y = to(y, FRONT[value][1], turnsY)
    cube.style.transitionDuration = ms + 'ms'
    cube.style.transform = `translateZ(calc(var(--die) / -2)) rotateX(${x}deg) rotateY(${y}deg)`
    el.dataset.v = String(value)
    el.setAttribute('aria-label', String(value))
  }
  turn(1, 0, 0, 0)
  return {
    el,
    show: value => { if (el.dataset.v !== String(value)) turn(value, 0, 0, 0) },
    roll(value, place) {
      // Neighbours turn different ways and stop one after another, as thrown dice do.
      const ms = 620 + place * 70, way = place % 2 ? 1 : -1
      turn(value, way * (place % 3 === 1 ? 2 : 1), -way * (place % 3 === 1 ? 1 : 2), ms)
      el.style.setProperty('--roll', ms + 'ms')
      el.classList.remove('hop')
      void el.offsetWidth
      el.classList.add('hop')
    },
  }
}
