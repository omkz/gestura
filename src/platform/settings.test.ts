import { describe, expect, it } from 'vitest'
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