import { ArrowLeft } from 'lucide'
import type { Role } from '../net/crypto'
import type { LinkState } from '../net/link'
import { h, iconButton, line } from '../ui/dom'
import { t } from '../ui/i18n'

/** What a game gets from the app. It never touches the link or the storage directly. */
export interface Table {
  /** The other person, or the group's name. */
  peer: string
  group: boolean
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
  leave(): void
}

export interface GameScreen {
  el: HTMLElement[]
  receive(from: string, data: unknown): void
  stop(): void
}

/** Title bar shared by the games: back, name, something of the game's own, and the line. */
export function gameBar(o: Table, title: string, extra?: HTMLElement) {
  const wire = h('span')
  let shape = ''
  return {
    el: h('header', { className: 'bar' }, iconButton(ArrowLeft, t('back'), o.leave, 'back'), h('h1', {}, title), extra, wire),
    refresh() {
      const s = o.state(), now = s.route + s.trying
      if (now !== shape) { shape = now; wire.replaceChildren(line(s.route, s.trying)) }
    },
  }
}
export const fill = (text: string, name: string, game = '') => text.replace('{name}', name).replace('{game}', game)
