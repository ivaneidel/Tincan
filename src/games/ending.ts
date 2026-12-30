import { Flag } from 'lucide'
import { h, iconButton } from '../ui/dom'
import { t } from '../ui/i18n'
import { fill, type Table } from './screen'
import type { Ending, Synced } from './sync'

export const endingFor = <T>(o: Table, empty: T, match: Ending<T>['match']): Ending<T> | undefined =>
  o.solo ? undefined : { me: o.me, empty, match, load: o.ended.load, save: o.ended.save }

/**
 * Ends a match before its time: one player asks, the others answer, and once all agree it closes for everyone.
 * The question lies over the title bar and never blocks the game, or asking would be a way to disturb a rival.
 */
export function endVote<T>(o: Table, sync: Synced<T>, bar: HTMLElement) {
  const now = () => performance.now()
  const button = iconButton(Flag, t('endMatch'), () => {
    if (sync.pending()) return sync.agree(now())
    if (!sync.canAsk(now())) return
    document.body.append(sure)
    sure.showModal()
  }, 'end-match')
  button.hidden = true
  bar.querySelector('h1')!.after(button)
  const sure = h('dialog', { 'aria-label': t('endMatch') }, h('h2', {}, t('endMatch')), h('p', {}, t('endMatchText')), h('div', { className: 'pair' },
    h('button', { type: 'button', className: 'btn', onclick: () => sure.close() }, t('cancel')),
    h('button', { type: 'button', className: 'btn danger', onclick: () => { sure.close(); sync.agree(now()); render() } }, t('endMatchAsk'))))
  sure.addEventListener('close', () => sure.remove())

  const say = h('p', { role: 'status' })
  const keep = h('button', { type: 'button', className: 'btn keep', onclick: () => { sync.refuse(now()); render() } }, t('keepPlaying'))
  const yes = h('button', { type: 'button', className: 'btn danger yes', onclick: () => { sync.agree(now()); render() } }, t('endMatchYes'))
  const box = h('div', { className: 'vote', hidden: true }, say, h('div', { className: 'answers' }, keep, yes))
  document.body.append(box)
  /** The question on screen, to tell how it was answered. */
  let asked = '', refusal = '', refusedAt = 0, left = false

  function render() {
    const n = now(), v = sync.pending(), last = sync.vote, player = !!v && (v.yes.includes(o.me) || sync.missing(n).includes(o.me))
    button.hidden = !sync.canAsk(n)
    if (button.hidden && sure.open) sure.close()
    let text = '', mine = false
    if (sync.closing) text = t('endMatchDone')
    else if (v && player) {
      asked = `${v.g}.${v.n}`; refusal = ''
      mine = v.yes.includes(o.me)
      text = mine ? fill(t('endMatchWait'), sync.missing(n).map(o.nameOf).join(', ')) : fill(t('endMatchBy'), o.nameOf(v.by))
    } else if (last?.no && asked === `${last.g}.${last.n}`) {
      asked = ''
      if (last.no !== o.me) { refusal = fill(t('endMatchNo'), o.nameOf(last.no)); refusedAt = n }
    }
    if (!text && refusal && n - refusedAt < 4000) text = refusal
    if (say.textContent !== text) say.textContent = text
    keep.hidden = !v || !player; yes.hidden = keep.hidden || mine
    box.hidden = !text
    // Not from inside a message being handled: leaving takes this screen apart.
    if (!left && sync.settled(n)) { left = true; setTimeout(() => { if (!gone) o.leave() }, 0) }
  }
  let gone = false
  const timer = setInterval(render, 200)
  return { stop() { gone = true; clearInterval(timer); if (sure.open) sure.close(); sure.remove(); box.remove() } }
}
