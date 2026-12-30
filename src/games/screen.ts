import { ArrowLeft, RotateCcw, X } from 'lucide'
import type { Role } from '../net/crypto'
import type { LinkState } from '../net/link'
import { h, icon, iconButton, line } from '../ui/dom'
import { t } from '../ui/i18n'

/** What a game gets from the app. It never touches the link or the storage directly. */
export interface Table {
  /** The other person, or the group's name. */
  peer: string
  group: boolean
  /** Against the machine: no line to show, and anyone may start again. */
  solo?: boolean
  /** Two players only: which side of the link this phone is. */
  role: Role
  /** Player ids: '0' and '1' between two contacts, member keys in a group. */
  me: string
  others(): string[]
  nameOf(id: string): string
  relayed(id: string): boolean
  state(): LinkState
  /** Direct only, may be lost. */
  sendFast(data: unknown): boolean
  /** Any route. Can still be lost, so games repeat until confirmed. */
  send(to: string, data: unknown): boolean
  load(): unknown
  save(state: unknown): void
  /** Number of the last match that everyone agreed to end early. */
  ended: { load(): unknown; save(closed: number): void }
  leave(): void
}

/** What a game played with nobody else gets. */
export type Alone = Pick<Table, 'load' | 'save' | 'leave'>

export interface GameScreen {
  el: HTMLElement[]
  receive(from: string, data: unknown): void
  /** Drops the game in progress and starts another. Only offered when playing alone. */
  restart?(): void
  stop(): void
}

/** Title bar shared by the games: back, name, something of the game's own, and the line. */
export function gameBar(o: Table, title: string, extra?: HTMLElement) {
  const wire = h('span')
  let shape = ''
  return {
    el: h('header', { className: 'bar' }, iconButton(ArrowLeft, t('back'), o.leave, 'back'), h('h1', {}, title), extra, !o.solo && wire),
    refresh() {
      const s = o.state(), now = s.route + s.trying
      if (now !== shape) { shape = now; wire.replaceChildren(line(s.route, s.trying)) }
    },
  }
}
export const fill = (text: string, name: string, game = '') => text.replace('{name}', name).replace('{game}', game)

/**
 * The result, on top of the game. Only a winner can start another one; if every winner has left,
 * anyone still here can, or the group would be stuck.
 */
export function endModal(o: Table, onAgain: () => void) {
  const title = h('h2', { role: 'status' }), list = h('ol', { className: 'ranking' }), wait = h('p', { className: 'muted small' })
  const again = h('button', { type: 'button', className: 'btn primary', onclick: onAgain }, icon(RotateCcw, 18), t('playAgain'))
  const box = h('dialog', { className: 'end' }, h('header', { className: 'bar' }, title, iconButton(X, t('close'), () => box.close())), list, wait, again,
    h('button', { type: 'button', className: 'btn', onclick: o.leave }, t(o.solo ? 'back' : 'backToChat')))
  let shown: number | string | null = null
  return {
    /** `game` identifies the match, so closing the box to look at the board keeps it closed. */
    show(game: number | string, text: string, ranking: [string, string][], winners: string[], here: string[]) {
      const left = winners.filter(w => w === o.me || here.includes(w)), may = o.solo || !left.length || left.includes(o.me), ready = here.length > 0
      title.textContent = text
      const key = JSON.stringify(ranking)
      if (list.dataset.k !== key) { list.dataset.k = key; list.replaceChildren(...ranking.map(([who, n]) => h('li', {}, h('span', {}, who), h('b', {}, n)))) }
      again.hidden = !may
      again.disabled = !ready
      const say = !ready ? t('endAlone') : may ? '' : fill(t('endWait'), left.map(o.nameOf).join(', '))
      if (wait.textContent !== say) wait.textContent = say
      if (shown !== game) { shown = game; document.body.append(box); if (!box.open) box.showModal() }
    },
    hide() { shown = null; if (box.open) box.close(); box.remove() },
  }
}
