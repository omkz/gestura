import { phaseRemainingMs, remainingPlayMs, type GameState } from './game'
import type { SoundId } from '../../platform/audio'

export function collectEggRushSoundEvents(previous: GameState, next: GameState, out: SoundId[]): void {
  out.length = 0

  for (const effect of next.effects) {
    if (previous.effects.includes(effect)) continue
    if (effect.type === 'catch') {
      out.push(effect.kind === 'golden' ? 'chime' : effect.kind === 'bomb' ? 'explosion' : 'pop')
    } else if (effect.kind !== 'bomb') {
      out.push('crack')
    }
  }

  if (next.phase === 'countdown' || next.phase === 'resuming') {
    const previousSecond = previous.phase === next.phase
      ? Math.ceil(phaseRemainingMs(previous) / 1_000)
      : 0
    const nextSecond = Math.ceil(phaseRemainingMs(next) / 1_000)
    if (nextSecond >= 1 && nextSecond <= 3 && nextSecond !== previousSecond) out.push('beep')
  }

  if (next.phase === 'play' && (previous.phase === 'countdown' || previous.phase === 'resuming')) {
    out.push('start')
  }

  if (next.phase === 'play' && previous.phase === 'play') {
    const previousSecond = Math.ceil(remainingPlayMs(previous) / 1_000)
    const nextSecond = Math.ceil(remainingPlayMs(next) / 1_000)
    for (let second = Math.min(10, previousSecond - 1); second >= Math.max(1, nextSecond); second -= 1) {
      out.push('tick')
    }
  }

  if (next.phase === 'results' && previous.phase !== 'results') out.push('complete')
}