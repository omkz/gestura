import { describe, expect, it } from 'vitest'
import { createGame, PLAY_DURATION_MS, type GameEffect, type GameState } from './game'
import { collectEggRushSoundEvents } from './sounds'
import type { SoundId } from '../../platform/audio'

function effect(type: GameEffect['type'], kind: GameEffect['kind']): GameEffect {
  return {
    type,
    x: 100,
    y: 300,
    atMs: 100,
    basketCenterX: 100,
    points: kind === 'normal' ? 10 : kind === 'golden' ? 30 : -20,
    kind,
  }
}

function collect(previous: GameState, next: GameState): SoundId[] {
  const sounds: SoundId[] = []
  collectEggRushSoundEvents(previous, next, sounds)
  return sounds
}

function phaseState(phase: GameState['phase'], lastUpdateAt: number, playClockMs = 0): GameState {
  return {
    ...createGame(),
    phase,
    phaseStartedAt: 0,
    lastUpdateAt,
    playClockMs,
  }
}

describe('Egg Rush sound events', () => {
  it('maps new catches to one matching sound and does not replay existing effects', () => {
    const previous = createGame()
    const next = {
      ...previous,
      effects: [effect('catch', 'normal'), effect('catch', 'golden'), effect('catch', 'bomb')],
    }
    const sounds: SoundId[] = ['tick']

    collectEggRushSoundEvents(previous, next, sounds)
    expect(sounds).toEqual(['pop', 'chime', 'explosion'])
    collectEggRushSoundEvents(next, next, sounds)
    expect(sounds).toEqual([])
  })

  it('plays a subtle crack for missed eggs and stays silent for missed bombs', () => {
    const previous = createGame()
    expect(collect(previous, { ...previous, effects: [effect('break', 'normal')] })).toEqual(['crack'])
    expect(collect(previous, { ...previous, effects: [effect('break', 'golden')] })).toEqual(['crack'])
    expect(collect(previous, { ...previous, effects: [effect('break', 'bomb')] })).toEqual([])
  })

  it('beeps at each countdown second and plays a distinct start beep', () => {
    const practice = phaseState('practice', 0)
    const countdown3 = phaseState('countdown', 0)
    const countdown2 = phaseState('countdown', 1_000)
    const countdown1 = phaseState('countdown', 2_000)
    const play = phaseState('play', 3_000)

    expect(collect(practice, countdown3)).toEqual(['beep'])
    expect(collect(countdown3, countdown2)).toEqual(['beep'])
    expect(collect(countdown2, countdown1)).toEqual(['beep'])
    expect(collect(countdown1, play)).toEqual(['start'])
  })

  it('ticks once for each crossed final-second boundary, but not while paused', () => {
    const before = phaseState('play', 0, PLAY_DURATION_MS - 11_000)
    const after = phaseState('play', 0, PLAY_DURATION_MS - 1_000)
    expect(collect(before, after)).toEqual(Array.from({ length: 10 }, () => 'tick'))
    expect(collect(after, phaseState('paused', 100, after.playClockMs))).toEqual([])
    expect(collect(phaseState('paused', 100), phaseState('resuming', 100))).toEqual(['beep'])
    expect(collect(phaseState('resuming', 2_000), phaseState('play', 2_000))).toEqual(['start'])
  })

  it('plays the completion sound once when results begin', () => {
    const play = phaseState('play', 0, PLAY_DURATION_MS - 100)
    const results = phaseState('results', 60_000, PLAY_DURATION_MS)
    expect(collect(play, results)).toEqual(['complete'])
    expect(collect(results, results)).toEqual([])
  })
})