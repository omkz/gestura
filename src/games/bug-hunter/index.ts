import type { MiniGame } from '../../platform/mini-game'
import { createGame, resetGame, resumeGame, updateGame, type GameState } from './game'
import { renderGame } from './render'
import { collectBugHunterSoundEvents } from './sounds'

export const bugHunter: MiniGame<GameState> = {
  create: createGame,
  reset: resetGame,
  resume: resumeGame,
  update: updateGame,
  render: renderGame,
  collectSounds: collectBugHunterSoundEvents,
  statusText(state) {
    switch (state.phase) {
      case 'ready':
        return state.activationStartedAt === null ? 'Thumbs up to start!' : 'Hold your thumbs up…'
      case 'practice':
        return 'Hit the bug to start the round!'
      case 'countdown':
        return 'Get ready!'
      case 'play':
        return 'Point at the bug!'
      case 'paused':
        return 'Raise one hand to continue.'
      case 'resuming':
        return 'Get back into position.'
      case 'results':
        return 'Round complete!'
    }
  },
  control: 'fingertip',
  objectLabel: 'Bugs',
  countObjects: (state) => state.target === null ? 0 : 1,
  countEffects: () => 0,
}