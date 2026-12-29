import type { MiniGame } from '../platform/mini-game'
import { bugHunter } from './bug-hunter'
import { eggRush } from './egg-rush'

export function selectGame(search: string): MiniGame<unknown> {
  return new URLSearchParams(search).get('game') === 'bug-hunter' ? bugHunter : eggRush
}