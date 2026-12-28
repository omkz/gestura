export interface PauseClock {
  readonly isPaused: boolean
  pause(realNow: number): void
  resume(realNow: number): void
  now(realNow: number): number
}

export interface SettingsCloseKeyEvent {
  key: string
}

export function createPauseClock(): PauseClock {
  let pausedAt: number | null = null
  let pausedDuration = 0
  let lastValue = Number.NEGATIVE_INFINITY

  const monotonic = (value: number): number => {
    const finiteValue = Number.isFinite(value) ? value : (Number.isFinite(lastValue) ? lastValue : 0)
    lastValue = Math.max(lastValue, finiteValue)
    return lastValue
  }

  return {
    get isPaused(): boolean {
      return pausedAt !== null
    },
    pause(realNow: number): void {
      if (pausedAt !== null) return
      monotonic(realNow - pausedDuration)
      pausedAt = Number.isFinite(realNow) ? realNow : lastValue + pausedDuration
    },
    resume(realNow: number): void {
      if (pausedAt === null) return
      const finiteNow = Number.isFinite(realNow) ? realNow : pausedAt
      pausedDuration += Math.max(0, finiteNow - pausedAt)
      pausedAt = null
      monotonic(finiteNow - pausedDuration)
    },
    now(realNow: number): number {
      const effectiveNow = pausedAt === null
        ? realNow - pausedDuration
        : pausedAt - pausedDuration
      return monotonic(effectiveNow)
    },
  }
}

export function isSettingsCloseKey(event: SettingsCloseKeyEvent): boolean {
  return event.key === 'Escape'
}

export function focusTrapIndex(current: number, count: number, backwards: boolean): number | null {
  if (count <= 0) return null
  if (current < 0 || current >= count) return backwards ? count - 1 : 0
  if (backwards && current === 0) return count - 1
  if (!backwards && current === count - 1) return 0
  return null
}