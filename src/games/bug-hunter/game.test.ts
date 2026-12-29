import { describe, expect, it } from 'vitest'
import { createPauseClock } from '../../platform/settings'
import {
  COUNTDOWN_MS,
  PLAY_DURATION_MS,
  RESULTS_MS,
  TARGET_RADIUS,
  crosshairFromFingertip,
  createGame,
  phaseRemainingMs,
  remainingPlayMs,
  resumeGame,
  segmentHitsCircle,
  updateGame,
  type GameState,
} from './game'
import type { HandInput } from '../../platform/mini-game'

const handInput = (x: number, y: number, thumbsUp = false): HandInput => ({
  palm: null,
  fingertip: { x, y },
  thumbsUp,
})

function acquireTracking(): GameState {
  let game = createGame()
  for (let nowMs = 0; nowMs <= 300; nowMs += 50) {
    game = updateGame(game, handInput(0.5, 0.5), nowMs)
  }
  return game
}

function startPractice(): GameState {
  let game = createGame()
  for (let nowMs = 0; nowMs <= 500; nowMs += 50) {
    game = updateGame(game, handInput(0.7, 0.5, true), nowMs)
  }
  return game
}

function screenInput(x: number, y: number, thumbsUp = false): HandInput {
  return handInput(0.9 - x / 640 * 0.8, 0.1 + y / 480 * 0.8, thumbsUp)
}

function startPlay(): { game: GameState; nowMs: number } {
  let game = startPractice()
  const practiceTarget = game.target!
  let nowMs = 500
  game = updateGame(game, screenInput(game.crosshair!.x, game.crosshair!.y), nowMs += 50)
  game = updateGame(game, screenInput(practiceTarget.x, practiceTarget.y), nowMs += 50)
  expect(game.phase).toBe('countdown')
  expect(game.score).toBe(0)
  for (; nowMs < 600 + COUNTDOWN_MS; nowMs += 50) {
    game = updateGame(game, screenInput(practiceTarget.x, practiceTarget.y), nowMs + 50)
  }
  nowMs = 600 + COUNTDOWN_MS
  expect(game.phase).toBe('play')
  return { game, nowMs }
}

function baselineOutsideTarget(game: GameState, nowMs: number): { game: GameState; nowMs: number } {
  const target = game.target!
  const x = target.x < 320 ? target.x - 60 : target.x + 60
  return { game: updateGame(game, screenInput(x, target.y), nowMs + 50), nowMs: nowMs + 50 }
}

function sweepAcrossTarget(game: GameState, nowMs: number): { game: GameState; nowMs: number } {
  const target = game.target!
  const left = target.x - 60
  const right = target.x + 60
  game = updateGame(game, screenInput(left, target.y), nowMs += 50)
  game = updateGame(game, screenInput(right, target.y), nowMs += 50)
  return { game, nowMs }
}

describe('crosshairFromFingertip', () => {
  it('maps all four active-area corners and the center to the playfield', () => {
    expect(crosshairFromFingertip({ x: 0.1, y: 0.1 })).toEqual({ x: 640, y: 0 })
    expect(crosshairFromFingertip({ x: 0.9, y: 0.1 })).toEqual({ x: 0, y: 0 })
    expect(crosshairFromFingertip({ x: 0.1, y: 0.9 })).toEqual({ x: 640, y: 480 })
    expect(crosshairFromFingertip({ x: 0.9, y: 0.9 })).toEqual({ x: 0, y: 480 })
    expect(crosshairFromFingertip({ x: 0.5, y: 0.5 })).toEqual({ x: 320, y: 240 })
  })

  it('clamps points beyond and within the inactive camera margins', () => {
    expect(crosshairFromFingertip({ x: -0.5, y: -0.5 })).toEqual({ x: 640, y: 0 })
    expect(crosshairFromFingertip({ x: 1.5, y: 1.5 })).toEqual({ x: 0, y: 480 })
    expect(crosshairFromFingertip({ x: 0.05, y: 0.95 })).toEqual({ x: 640, y: 480 })
    expect(crosshairFromFingertip({ x: 0.95, y: 0.05 })).toEqual({ x: 0, y: 0 })
  })

  it('mirrors horizontal movement exactly once and rejects non-finite points', () => {
    const leftward = crosshairFromFingertip({ x: 0.25, y: 0.5 })
    const rightward = crosshairFromFingertip({ x: 0.75, y: 0.5 })

    expect(leftward?.x).toBe(520)
    expect(rightward?.x).toBeCloseTo(120)
    expect(leftward?.x).toBeGreaterThan(rightward?.x ?? 0)
    expect(crosshairFromFingertip({ x: Number.NaN, y: 0.5 })).toBeNull()
    expect(crosshairFromFingertip({ x: 0.5, y: Number.POSITIVE_INFINITY })).toBeNull()
  })
})

describe('Bug Hunter tracking and activation', () => {
  it('starts practice after a tracked thumbs-up hold', () => {
    const game = startPractice()

    expect(game.phase).toBe('practice')
    expect(game.trackingStatus).toBe('tracking')
    expect(game.crosshair?.x).toBeCloseTo(160)
    expect(game.crosshair?.y).toBe(240)
  })

  it('requires a fresh thumbs-up sample to complete activation', () => {
    let game = createGame()
    for (let nowMs = 0; nowMs <= 300; nowMs += 50) {
      game = updateGame(game, handInput(0.7, 0.5, true), nowMs)
    }
    game = updateGame(game, null, 500)

    expect(game.phase).toBe('ready')
    game = updateGame(game, handInput(0.7, 0.5, true), 525)
    expect(game.phase).toBe('practice')
  })

  it('moves the crosshair only for fresh samples and keeps it between results', () => {
    let game = acquireTracking()
    expect(game.crosshair).toEqual({ x: 320, y: 240 })

    game = updateGame(game, null, 350)
    expect(game.crosshair).toEqual({ x: 320, y: 240 })

    game = updateGame(game, handInput(0.7, 0.5), 400)
    expect(game.crosshair?.x).toBeCloseTo(160)
    expect(game.crosshair?.y).toBe(240)
  })

  it('returns to ready and clears the crosshair when tracking is lost in practice', () => {
    let game = startPractice()
    game = updateGame(game, null, 749)
    expect(game.phase).toBe('practice')

    game = updateGame(game, null, 750)

    expect(game.phase).toBe('ready')
    expect(game.trackingStatus).toBe('lost')
    expect(game.crosshair).toBeNull()
  })
})

describe('Bug Hunter collision and round flow', () => {
  it('detects a swept segment, rejects a near miss, and handles coincident points', () => {
    const center = { x: 320, y: 240 }
    expect(segmentHitsCircle({ x: 260, y: 240 }, { x: 380, y: 240 }, center, TARGET_RADIUS)).toBe(true)
    expect(segmentHitsCircle({ x: 260, y: 277 }, { x: 380, y: 277 }, center, TARGET_RADIUS)).toBe(false)
    expect(segmentHitsCircle(center, center, center, TARGET_RADIUS)).toBe(true)
    expect(segmentHitsCircle({ x: 260, y: 240 }, { x: 260, y: 240 }, center, TARGET_RADIUS)).toBe(false)
  })

  it('starts practice, then starts the countdown on the first hit without awarding points', () => {
    const { game } = startPlay()

    expect(game.phase).toBe('play')
    expect(game.score).toBe(0)
    expect(game.catches).toBe(0)
    expect(remainingPlayMs(game)).toBe(PLAY_DURATION_MS)
    expect(phaseRemainingMs(game)).toBe(0)
  })

  it('excludes Settings pause time from the elapsed round timer', () => {
    const clock = createPauseClock()
    const playing = startPlay()
    const pauseAt = playing.nowMs + 50
    let game = updateGame(playing.game, null, clock.now(pauseAt))
    const elapsedBeforePause = game.roundElapsedMs
    clock.pause(pauseAt)
    expect(clock.now(pauseAt + 30_000)).toBe(pauseAt)
    clock.resume(pauseAt + 30_000)
    game = updateGame(game, null, clock.now(pauseAt + 30_050))

    expect(game.roundElapsedMs - elapsedBeforePause).toBe(50)
    expect(remainingPlayMs(game)).toBe(PLAY_DURATION_MS - game.roundElapsedMs)
  })

  it('awards one swept hit, tracks streaks, and cannot hit twice without another target', () => {
    const playing = startPlay()
    const started = baselineOutsideTarget(playing.game, playing.nowMs)
    const hit = sweepAcrossTarget(started.game, started.nowMs)

    expect(hit.game.score).toBe(10)
    expect(hit.game.catches).toBe(1)
    expect(hit.game.streak).toBe(1)
    expect(hit.game.longestStreak).toBe(1)
    expect(hit.game.target).toBeNull()
    expect(hit.game.nextSpawnAt).toBe(hit.game.playClockMs + 150)

    const repeated = updateGame(hit.game, screenInput(320, 240), hit.nowMs + 50)
    expect(repeated.score).toBe(10)
    expect(repeated.catches).toBe(1)
  })

  it('does not collide on a render-only frame and disarms a target until the cursor exits', () => {
    let { game, nowMs } = startPlay()
    const target = game.target!
    game = { ...game, sweepFrom: { x: target.x - 60, y: target.y } }
    const previousSweep = game.sweepFrom
    game = updateGame(game, null, nowMs += 50)
    expect(game.score).toBe(0)
    expect(game.target).not.toBeNull()
    expect(game.sweepFrom).toEqual(previousSweep)

    game = {
      ...game,
      target: { ...game.target!, armed: false },
      sweepFrom: null,
    }
    game = updateGame(game, screenInput(target.x, target.y), nowMs += 50)
    expect(game.score).toBe(0)
    expect(game.target?.armed).toBe(false)

    game = updateGame(game, screenInput(target.x + 60, target.y), nowMs += 50)
    expect(game.score).toBe(0)
    expect(game.target?.armed).toBe(true)
    game = updateGame(game, screenInput(target.x, target.y), nowMs += 50)
    expect(game.score).toBe(10)
  })

  it('resets the sweep baseline when a target spawns but keeps later fast sweeps valid', () => {
    let { game, nowMs } = startPlay()
    const target = game.pattern.positions[1]!
    game = {
      ...game,
      target: null,
      targetIndex: 1,
      nextSpawnAt: game.playClockMs + 50,
      sweepFrom: { x: target.x - 60, y: target.y },
      crosshair: { x: target.x + 60, y: target.y },
    }

    game = updateGame(game, null, nowMs += 50)
    expect(game.target?.id).toBe(1)
    expect(game.sweepFrom).toBeNull()
    game = updateGame(game, screenInput(target.x + 60, target.y), nowMs += 50)
    expect(game.score).toBe(0)

    game = updateGame(game, screenInput(target.x - 60, target.y), nowMs += 50)
    expect(game.score).toBe(10)
  })

  it('does not score on spawn or recovery inside a target, then scores after exit and re-entry', () => {
    let { game, nowMs } = startPlay()
    const target = game.target!
    game = { ...game, sweepFrom: null, target: { ...target, armed: true } }
    game = updateGame(game, screenInput(target.x, target.y), nowMs += 50)
    expect(game.score).toBe(0)
    expect(game.target?.armed).toBe(false)

    game = { ...game, lastSampleAt: nowMs, sweepFrom: { x: target.x - 60, y: target.y } }
    for (let time = nowMs + 50; time <= nowMs + 250; time += 50) {
      game = updateGame(game, null, time)
    }
    nowMs += 250
    expect(game.phase).toBe('play')
    expect(game.crosshair).toBeNull()

    game = updateGame(game, screenInput(target.x, target.y), nowMs += 50)
    expect(game.score).toBe(0)
    expect(game.crosshair).toEqual({ x: target.x, y: target.y })
    expect(game.target?.armed).toBe(false)
    game = updateGame(game, screenInput(target.x + 60, target.y), nowMs += 50)
    expect(game.score).toBe(0)
    expect(game.target?.armed).toBe(true)
    game = updateGame(game, screenInput(target.x, target.y), nowMs += 50)
    expect(game.score).toBe(10)
  })

  it('clears settings-resume sweeps and requires a fresh baseline', () => {
    let { game, nowMs } = startPlay()
    const target = game.target!
    game = { ...game, sweepFrom: { x: target.x - 60, y: target.y } }
    game = resumeGame(game)
    expect(game.sweepFrom).toBeNull()
    game = updateGame(game, screenInput(target.x, target.y), nowMs += 50)
    expect(game.score).toBe(0)
  })

  it('updates the longest streak across consecutive hits and preserves it after an escape', () => {
    let { game, nowMs } = startPlay()
    let target = game.target!
    game = {
      ...game,
      playClockMs: 1_000,
      score: 10,
      catches: 1,
      streak: 1,
      longestStreak: 1,
      target: { ...target, spawnAt: 1_000, expiresAt: 3_000, armed: true },
      sweepFrom: { x: target.x - 60, y: target.y },
    }
    game = updateGame(game, screenInput(target.x + 60, target.y), nowMs += 50)
    expect(game.score).toBe(20)
    expect(game.catches).toBe(2)
    expect(game.streak).toBe(2)
    expect(game.longestStreak).toBe(2)

    target = {
      ...game.pattern.positions[1]!,
      id: 1,
      spawnAt: game.playClockMs,
      expiresAt: game.playClockMs + 100,
      armed: true,
    }
    game = {
      ...game,
      target,
      nextSpawnAt: Number.POSITIVE_INFINITY,
      streak: 2,
      longestStreak: 2,
    }
    game = updateGame(game, null, nowMs += 100)
    expect(game.streak).toBe(0)
    expect(game.longestStreak).toBe(2)
  })

  it('escapes expired targets, resets streak and waits 150 ms before spawning again', () => {
    let { game, nowMs } = startPlay()
    game = {
      ...game,
      streak: 3,
      longestStreak: 3,
      target: { ...game.target!, expiresAt: game.playClockMs + 100 },
    }
    const cursor = { x: game.target!.x + 60, y: game.target!.y }
    game = updateGame(game, screenInput(cursor.x, cursor.y), nowMs += 100)
    expect(game.target).toBeNull()
    expect(game.streak).toBe(0)
    expect(game.longestStreak).toBe(3)
    expect(game.nextSpawnAt).toBe(game.playClockMs + 150)
    game = updateGame(game, screenInput(cursor.x, cursor.y), nowMs += 100)
    expect(game.target).toBeNull()
    game = updateGame(game, screenInput(cursor.x, cursor.y), nowMs += 50)
    expect(game.target).not.toBeNull()
  })

  it('returns to ready when tracking is lost during practice or the initial countdown', () => {
    let game = startPractice()
    game = updateGame(game, null, 750)
    expect(game.phase).toBe('ready')

    game = startPractice()
    const practiceTarget = game.target!
    game = updateGame(game, screenInput(game.crosshair!.x, game.crosshair!.y), 550)
    game = updateGame(game, screenInput(practiceTarget.x, practiceTarget.y), 600)
    expect(game.phase).toBe('countdown')
    game = updateGame(game, null, 850)
    expect(game.phase).toBe('ready')
  })

  it('keeps play, target timers and the clock running without tracking, then hides and restores the crosshair', () => {
    let playing = startPlay()
    const startingClock = playing.game.playClockMs
    const startingTarget = playing.game.target!
    playing.game = {
      ...playing.game,
      target: { ...startingTarget, expiresAt: startingClock + 100 },
      nextSpawnAt: Number.POSITIVE_INFINITY,
    }
    for (let time = playing.nowMs + 50; time <= playing.nowMs + 300; time += 50) {
      playing.game = updateGame(playing.game, null, time)
    }

    expect(playing.game.phase).toBe('play')
    expect(playing.game.trackingStatus).toBe('lost')
    expect(playing.game.playClockMs).toBe(startingClock + 300)
    expect(playing.game.crosshair).toBeNull()
    expect(playing.game.target?.id).toBe(startingTarget.id + 1)

    const restoredTarget = playing.game.target!
    playing.game = updateGame(
      playing.game,
      screenInput(restoredTarget.x, restoredTarget.y),
      playing.nowMs + 350,
    )
    expect(playing.game.phase).toBe('play')
    expect(playing.game.crosshair).toEqual({ x: restoredTarget.x, y: restoredTarget.y })
    expect(playing.game.score).toBe(0)
  })

  it('freezes at the 60-second cutoff, shows results for five seconds, then resets', () => {
    let { game, nowMs } = startPlay()
    const target = game.target!
    game = {
      ...game,
      playClockMs: PLAY_DURATION_MS - 100,
      roundElapsedMs: PLAY_DURATION_MS - 100,
      phaseStartedAt: nowMs - (PLAY_DURATION_MS - 100),
      sweepFrom: { x: target.x - 60, y: target.y },
      score: 20,
      catches: 2,
      streak: 2,
      longestStreak: 2,
    }
    game = updateGame(game, screenInput(target.x + 60, target.y), nowMs += 100)
    expect(game.phase).toBe('results')
    expect(game.playClockMs).toBe(PLAY_DURATION_MS)
    expect(game.roundElapsedMs).toBe(PLAY_DURATION_MS)
    expect(game.score).toBe(20)
    expect(game.catches).toBe(2)
    expect(remainingPlayMs(game)).toBe(0)
    game = updateGame(game, null, nowMs + RESULTS_MS)
    expect(game.phase).toBe('ready')
    expect(game.score).toBe(0)
    expect(game.longestStreak).toBe(0)
  })

  it('ends on elapsed round time with bounded simulation and no timeout-step hit', () => {
    let { game, nowMs } = startPlay()
    const playStartedAt = nowMs
    const lastBeforeCutoff = playStartedAt + PLAY_DURATION_MS - 250
    while (nowMs < lastBeforeCutoff) {
      const previousClock = game.playClockMs
      nowMs += 250
      game = updateGame(game, screenInput(320, 240), nowMs)
      expect(game.playClockMs - previousClock).toBeLessThanOrEqual(100)
    }

    const target = game.target!
    game = {
      ...game,
      target: { ...target, expiresAt: game.playClockMs + 1_000, armed: true },
      nextSpawnAt: Number.POSITIVE_INFINITY,
      sweepFrom: { x: target.x - 60, y: target.y },
      lastSampleAt: nowMs,
    }
    const previousClock = game.playClockMs
    game = updateGame(game, screenInput(target.x + 60, target.y), nowMs + 250)

    expect(game.phase).toBe('results')
    expect(game.roundElapsedMs).toBe(PLAY_DURATION_MS)
    expect(game.playClockMs - previousClock).toBeLessThanOrEqual(100)
    expect(game.score).toBe(0)
  })
})