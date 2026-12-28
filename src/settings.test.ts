import { describe, expect, it } from 'vitest'
import { createGame, remainingPlayMs, updateGame, type GameState } from './game'
import { createPauseClock, focusTrapIndex, isSettingsCloseKey } from './settings'

describe('settings pause clock', () => {
  it('excludes paused time and resumes without a jump', () => {
    const clock = createPauseClock()

    expect(clock.now(100)).toBe(100)
    clock.pause(125)
    expect(clock.isPaused).toBe(true)
    expect(clock.now(5_000)).toBe(125)
    clock.resume(5_125)
    expect(clock.isPaused).toBe(false)
    expect(clock.now(5_150)).toBe(150)
  })

  it('keeps time monotonic when pause and resume calls repeat or timestamps arrive out of order', () => {
    const clock = createPauseClock()

    clock.pause(100)
    clock.pause(200)
    clock.resume(400)
    clock.resume(500)
    expect(clock.now(450)).toBe(150)
    expect(clock.now(600)).toBe(300)
  })

  it('freezes game timers over a long settings pause without losing tracking', () => {
    const clock = createPauseClock()
    let game: GameState = {
      ...createGame(),
      phase: 'play' as const,
      phaseStartedAt: 0,
      trackingStatus: 'tracking' as const,
      lastSampleAt: 0,
      lastUpdateAt: 0,
    }
    game = updateGame(game, 0.5, clock.now(0))
    game = updateGame(game, 0.5, clock.now(50))

    const timeBeforePause = game.playClockMs
    const remainingBeforePause = remainingPlayMs(game)
    clock.pause(50)
    expect(clock.now(30_050)).toBe(50)
    clock.resume(30_050)
    game = updateGame(game, 0.5, clock.now(30_100))

    expect(game.trackingStatus).toBe('tracking')
    expect(game.playClockMs - timeBeforePause).toBeLessThanOrEqual(50)
    expect(remainingPlayMs(game)).toBe(remainingBeforePause - (game.playClockMs - timeBeforePause))
  })
})

describe('settings keyboard helpers', () => {
  it('recognizes Escape for closing the overlay', () => {
    expect(isSettingsCloseKey({ key: 'Escape' })).toBe(true)
    expect(isSettingsCloseKey({ key: 'Enter' })).toBe(false)
  })

  it('wraps Tab focus at either end of the focusable controls', () => {
    expect(focusTrapIndex(0, 4, true)).toBe(3)
    expect(focusTrapIndex(3, 4, false)).toBe(0)
    expect(focusTrapIndex(1, 4, true)).toBeNull()
    expect(focusTrapIndex(-1, 4, false)).toBe(0)
    expect(focusTrapIndex(0, 0, false)).toBeNull()
  })
})