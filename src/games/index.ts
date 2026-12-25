import { Dices, Joystick, Shapes, Spade, type IconNode } from 'lucide'
import type { Key } from '../ui/i18n'
import { generalaScreen } from './generala'
import { pongScreen } from './pong'
import type { GameScreen, Table } from './screen'
import { shapesScreen } from './shapes'
import { trucoScreen } from './truco'

export interface Game {
  title: Key
  about: Key
  icon: IconNode
  open(o: Table): GameScreen
  /** How long after its last packet the other person still counts as waiting in the game. */
  linger: number
  /** Can be played by a group. */
  group: boolean
}
/** The key is also the channel name on the link. */
export const GAMES: Record<string, Game> = {
  truco: { title: 'truco', about: 'trucoAbout', icon: Spade, open: trucoScreen, linger: 25_000, group: true },
  generala: { title: 'generala', about: 'generalaAbout', icon: Dices, open: generalaScreen, linger: 25_000, group: true },
  shapes: { title: 'shapes', about: 'shapesAbout', icon: Shapes, open: shapesScreen, linger: 25_000, group: true },
  pong: { title: 'pong', about: 'pongAbout', icon: Joystick, open: pongScreen, linger: 1500, group: false },
}
