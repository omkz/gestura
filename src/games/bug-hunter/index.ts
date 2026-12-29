import type { MiniGame } from '../../platform/mini-game'
import { createGame, resetGame, updateGame, type GameState } from './game'
import { renderGame } from './render'

export const bugHunter: MiniGame<GameState> = {
  create: createGame,
  reset: resetGame,
  update: updateGame,
  render: renderGame,
  collectSounds: (_previous, _next, out) => {
    out.length = 0
  },
  statusText(state) {
    return state.phase === 'ready'
      ? state.activationStartedAt === null ? 'Thumbs up to start!' : 'Hold your thumbs up…'
      : 'Point at the bug!'
  },
  control: 'fingertip',
  objectLabel: 'Bugs',
  countObjects: () => 0,
  countEffects: () => 0,
}