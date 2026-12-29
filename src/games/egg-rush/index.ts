import type { MiniGame } from '../../platform/mini-game'
import { createGame, resetGame, updateGame, type GameState } from './game'
import { renderGame } from './render'
import { collectEggRushSoundEvents } from './sounds'

export const eggRush: MiniGame<GameState> = {
  create: createGame,
  reset: resetGame,
  update(state, input, nowMs) {
    return updateGame(state, input?.palm ?? null, nowMs, input?.thumbsUp)
  },
  render: renderGame,
  collectSounds: collectEggRushSoundEvents,
  statusText(state) {
    const messages = {
      ready: state.activationStartedAt === null ? 'Thumbs up to start!' : 'Hold your thumbs up…',
      practice: 'Practice — catch one egg to start the round.',
      countdown: 'Get ready…',
      play: 'Hand tracked — catch eggs, avoid bombs!',
      paused: 'Raise one hand to continue.',
      resuming: 'Hand found — resuming…',
      results: 'Round over.',
    }
    return messages[state.phase]
  },
  objectLabel: 'Eggs',
  control: 'palm',
  countObjects: (state) => state.eggs.length,
  countEffects: (state) => state.effects.length,
}