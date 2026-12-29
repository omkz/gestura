import { describe, expect, it } from 'vitest'
import { createPauseClock } from '../../platform/settings'
import {
  BASKET_OPENING_HALF_WIDTH,
  BASKET_WIDTH,
  BREAK_Y,
  BASKET_RIM_Y,
  EGG_SPAWN_Y,
  ACTIVATION_HOLD_MS,
  PLAY_DURATION_MS,
  WORLD_WIDTH,
  basketCenterFromUnit,
  activationProgress,
  createGame,
  eggY,
  remainingPlayMs,
  resetGame,
  scoreOf,
  updateGame,
  type GameState,
} from './game'
import type { DropKind, DropPattern, PracticeSettings } from './pattern'

const FAST_PRACTICE: PracticeSettings = { firstDelayMs: 0, gapMs: 100, fallMs: 100, unitXs: [0.5] }

interface Timed {
  game: GameState
  now: number
}

function acquireTracking(unitX: number, pattern?: DropPattern): GameState {
  let game = createGame(pattern)
  for (let time = 0; time <= 300; time += 50) {
    game = updateGame(game, unitX, time)
  }
  return game
}

function oneDrop(fallMs = 100, unitX = 0.5, kind: DropKind = 'normal'): DropPattern {
  return { cycleMs: 120_000, drops: [{ atMs: 0, unitX, fallMs, kind }] }
}

function step(timed: Timed, sample: number | null, untilMs: number, stepMs = 50, thumbsUp = sample !== null): Timed {
  let { game, now } = timed
  while (now < untilMs) {
    now = Math.min(untilMs, now + stepMs)
    game = updateGame(game, sample, now, thumbsUp)
  }
  return { game, now }
}

function playFrom(game: GameState, now = 0): Timed {
  let timed: Timed = { game: updateGame(game, 0.5, now, true), now }
  for (let guard = 0; timed.game.phase !== 'play'; guard += 1) {
    if (guard > 200) throw new Error(`Did not reach play; stuck in ${timed.game.phase}.`)
    timed = step(timed, 0.5, timed.now + 50)
  }
  return timed
}

function begin(game: GameState): Timed {
  return { game: updateGame(game, 0.5, 0, true), now: 0 }
}

function startPlay(pattern: DropPattern): Timed {
  return playFrom(createGame(pattern, FAST_PRACTICE))
}

describe('basketCenterFromUnit', () => {
  it('keeps the basket fully inside the world at either edge', () => {
    const left = basketCenterFromUnit(0)
    const right = basketCenterFromUnit(1)

    expect(left).toBeGreaterThan(0)
    expect(right).toBeLessThan(640)
    expect(left).toBe(BASKET_WIDTH / 2)
    expect(right).toBe(WORLD_WIDTH - BASKET_WIDTH / 2)
  })

  it('centers the basket for a midpoint input', () => {
    expect(basketCenterFromUnit(0.5)).toBe(320)
  })
})

describe('settings pause integration', () => {
  it('freezes game timers over a long settings pause without losing tracking', () => {
    const clock = createPauseClock()
    let game: GameState = {
      ...createGame(),
      phase: 'play',
      phaseStartedAt: 0,
      trackingStatus: 'tracking',
      lastSampleAt: 0,
      lastUpdateAt: 0,
    }
    game = updateGame(game, 0.5, clock.now(0))
    game = updateGame(game, 0.5, clock.now(50))

    const timeBeforePause = game.playClockMs
    const roundTimeBeforePause = game.roundElapsedMs
    const remainingBeforePause = remainingPlayMs(game)
    clock.pause(50)
    expect(clock.now(30_050)).toBe(50)
    clock.resume(30_050)
    game = updateGame(game, 0.5, clock.now(30_100))

    expect(game.trackingStatus).toBe('tracking')
    expect(game.playClockMs - timeBeforePause).toBeLessThanOrEqual(50)
    expect(game.roundElapsedMs - roundTimeBeforePause).toBe(50)
    expect(remainingPlayMs(game)).toBe(remainingBeforePause - (game.playClockMs - timeBeforePause))
  })
})

describe('tracking state', () => {
  it('requires 300 ms of continuous detection to acquire tracking', () => {
    let game = createGame()
    for (let time = 0; time <= 250; time += 50) {
      game = updateGame(game, 0.75, time)
    }
    expect(game.trackingStatus).toBe('searching')

    game = updateGame(game, 0.75, 299)
    expect(game.trackingStatus).toBe('searching')
    expect(game.phase).toBe('ready')
    game = updateGame(game, 0.75, 300)
    expect(game.trackingStatus).toBe('tracking')
    expect(game.phase).toBe('ready')
    expect(game.basketCenterX).toBe(WORLD_WIDTH / 2)
  })

  it('marks tracking lost after 250 ms without a sample', () => {
    let game = acquireTracking(0.25)

    game = updateGame(game, null, 549)
    expect(game.trackingStatus).toBe('tracking')
    game = updateGame(game, null, 550)
    expect(game.trackingStatus).toBe('lost')
  })

  it('restarts acquisition when a sample returns after the loss threshold', () => {
    let game = acquireTracking(0.25)

    game = updateGame(game, 0.75, 550)
    expect(game.trackingStatus).toBe('searching')
    for (let time = 600; time <= 800; time += 50) {
      game = updateGame(game, 0.75, time)
    }
    game = updateGame(game, 0.75, 849)
    expect(game.trackingStatus).toBe('searching')
    game = updateGame(game, 0.75, 850)
    expect(game.trackingStatus).toBe('tracking')
    expect(game.basketCenterX).toBe(WORLD_WIDTH / 2)
  })

  it('resets tracking and recent samples', () => {
    let game = acquireTracking(0.9)

    game = resetGame(game)

    expect(game.trackingStatus).toBe('searching')
    expect(game.phase).toBe('ready')
    expect(game.basketCenterX).toBe(320)
    expect(game.pattern).toEqual(createGame().pattern)
    expect(updateGame(game, null, 1000).trackingStatus).toBe('searching')
  })
})

describe('thumbs-up activation', () => {
  it('requires a continuous 500 ms hold after a valid sample', () => {
    let timed = begin(createGame())
    timed = step(timed, 0.5, ACTIVATION_HOLD_MS - 1)
    expect(timed.game.phase).toBe('ready')
    expect(activationProgress(timed.game)).toBeLessThan(1)

    timed = step(timed, 0.5, ACTIVATION_HOLD_MS)
    expect(timed.game.phase).toBe('practice')
    expect(timed.game.activationStartedAt).toBeNull()
  })

  it('requires a fresh thumbs-up sample to complete activation', () => {
    let game = createGame()
    for (let nowMs = 0; nowMs <= 300; nowMs += 50) {
      game = updateGame(game, 0.5, nowMs, true)
    }
    game = updateGame(game, null, 500)

    expect(game.phase).toBe('ready')
    game = updateGame(game, 0.5, 525, true)
    expect(game.phase).toBe('practice')
  })

  it('resets progress when the gesture is interrupted', () => {
    let timed = begin(createGame())
    timed = step(timed, 0.5, 200)
    expect(activationProgress(timed.game)).toBe(0.4)

    timed = step(timed, 0.5, 250, 50, false)
    expect(activationProgress(timed.game)).toBe(0)
    timed = step(timed, 0.5, 749)
    expect(timed.game.phase).toBe('ready')
    timed = step(timed, 0.5, 800)
    expect(timed.game.phase).toBe('practice')
  })

  it('clears activation progress when tracking is lost and requires another hold', () => {
    let timed = begin(createGame())
    timed = step(timed, 0.5, 300)
    for (let now = 350; now <= 550; now += 50) {
      timed = { game: updateGame(timed.game, null, now), now }
    }
    expect(timed.game.trackingStatus).toBe('lost')
    expect(activationProgress(timed.game)).toBe(0)

    timed = step(timed, 0.5, 850)
    expect(timed.game.phase).toBe('ready')
    timed = step(timed, 0.5, 1_100)
    expect(timed.game.phase).toBe('practice')
  })

  it('does not activate without a thumbs-up gesture', () => {
    let game = createGame()
    for (let now = 0; now <= 1_000; now += 50) {
      game = updateGame(game, 0.5, now, false)
    }
    expect(game.phase).toBe('ready')
    expect(activationProgress(game)).toBe(0)
  })

  it('keeps the hold through frames without a new inference result', () => {
    let game = updateGame(createGame(), 0.5, 0, true)
    game = updateGame(game, 0.5, 300, true)
    game = updateGame(game, null, 350)

    expect(game.phase).toBe('ready')
    expect(activationProgress(game)).toBe(0.7)
  })

  it('does not require the gesture again during practice or play', () => {
    let timed = begin(createGame(oneDrop(), FAST_PRACTICE))
    timed = step(timed, 0.5, ACTIVATION_HOLD_MS)
    timed = step(timed, 0.5, 550, 50, false)
    timed = step(timed, 0.5, 600, 50, false)
    expect(timed.game.phase).toBe('countdown')

    timed = step(timed, 0.5, 3_600, 50, false)
    expect(timed.game.phase).toBe('play')
  })
})

describe('falling eggs', () => {
  it('catches an egg when it crosses the basket opening', () => {
    let timed = startPlay(oneDrop())

    timed = step(timed, 0.5, timed.now + 100, 100)

    expect(timed.game.eggs).toHaveLength(0)
    expect(timed.game.effects.map((effect) => effect.type)).toContain('catch')
  })

  it('breaks and removes an egg that misses the basket', () => {
    let timed = startPlay(oneDrop(100, 1))

    timed = step(timed, 0.5, timed.now + 100, 100)

    expect(timed.game.eggs).toHaveLength(0)
    expect(timed.game.catches).toBe(0)
    expect(timed.game.effects).toContainEqual(expect.objectContaining({ type: 'break', y: BREAK_Y }))
  })

  it('catches a fast egg even when one step passes both the rim and ground', () => {
    let timed = startPlay(oneDrop(20))

    timed = step(timed, 0.5, timed.now + 100, 100)

    expect(timed.game.eggs).toHaveLength(0)
    expect(timed.game.catches).toBe(1)
    expect(timed.game.effects.map((effect) => effect.type)).not.toContain('break')
  })

  it('catches a golden egg for 30 points, then deducts 20 for a caught bomb', () => {
    const pattern: DropPattern = {
      cycleMs: 120_000,
      drops: [
        { atMs: 0, unitX: 0.5, fallMs: 200, kind: 'golden' },
        { atMs: 500, unitX: 0.5, fallMs: 200, kind: 'bomb' },
      ],
    }
    let timed = startPlay(pattern)

    timed = step(timed, 0.5, timed.now + 800)

    expect(timed.game.catches).toBe(1)
    expect(scoreOf(timed.game)).toBe(10)
    expect(timed.game.effects.filter((effect) => effect.type === 'catch').map((effect) => effect.points))
      .toEqual([30, -20])
  })

  it('floors a bomb penalty at zero and does not penalize a missed bomb', () => {
    let timed = startPlay(oneDrop(100, 0.5, 'bomb'))
    timed = step(timed, 0.5, timed.now + 100, 100)
    expect(scoreOf(timed.game)).toBe(0)
    expect(timed.game.effects).toContainEqual(expect.objectContaining({ type: 'catch', kind: 'bomb', points: 0 }))

    timed = startPlay(oneDrop(100, 1, 'bomb'))
    timed = step(timed, 0.5, timed.now + 100, 100)
    expect(scoreOf(timed.game)).toBe(0)
    expect(timed.game.effects).toContainEqual(expect.objectContaining({ type: 'break', kind: 'bomb', points: 0 }))
  })

  it('applies multiple collision scores in rim-crossing order within one update', () => {
    const bombFirst: DropPattern = {
      cycleMs: 120_000,
      drops: [
        { atMs: 0, unitX: 0.5, fallMs: 200, kind: 'normal' },
        { atMs: 50, unitX: 0.5, fallMs: 120, kind: 'bomb' },
      ],
    }
    let timed = startPlay(bombFirst)
    timed = step(timed, 0.5, timed.now + 200, 100)
    expect(scoreOf(timed.game)).toBe(10)

    const bombLast: DropPattern = {
      cycleMs: 120_000,
      drops: [
        { atMs: 0, unitX: 0.5, fallMs: 120, kind: 'normal' },
        { atMs: 50, unitX: 0.5, fallMs: 120, kind: 'bomb' },
      ],
    }
    timed = startPlay(bombLast)
    timed = step(timed, 0.5, timed.now + 200, 100)
    expect(scoreOf(timed.game)).toBe(0)
    expect(timed.game.effects).toContainEqual(expect.objectContaining({ type: 'catch', kind: 'bomb', points: -10 }))
  })

  it('uses the basket position interpolated at the crossing during a fast sweep', () => {
    const eggX = 540
    const eggUnitX = (eggX - BASKET_WIDTH / 2) / (WORLD_WIDTH - BASKET_WIDTH)
    let timed = startPlay(oneDrop(100, eggUnitX))

    timed = step(timed, 1, timed.now + 100, 100)

    expect(timed.game.basketCenterX - eggX).toBeGreaterThan(BASKET_OPENING_HALF_WIDTH)
    expect(timed.game.catches).toBe(1)
  })

  it('produces the same simulation result at different frame intervals', () => {
    const pattern: DropPattern = {
      cycleMs: 2_000,
      drops: [
        { atMs: 0, unitX: 0.5, fallMs: 1_000 },
        { atMs: 500, unitX: 0.5, fallMs: 1_000 },
      ],
    }
    const simulate = (stepMs: number): GameState => {
      const start = startPlay(pattern)
      return step(start, 0.5, start.now + 1_000, stepMs).game
    }
    const fine = simulate(20)
    const coarse = simulate(50)

    expect(fine.playClockMs).toBe(coarse.playClockMs)
    expect(fine.eggs.map((egg) => [egg.id, eggY(egg, fine.playClockMs)])).toEqual(
      coarse.eggs.map((egg) => [egg.id, eggY(egg, coarse.playClockMs)]),
    )
    expect(fine.effects).toEqual(coarse.effects)
    expect(fine.catches).toBe(coarse.catches)
  })
})

describe('round flow', () => {
  it('practices one egg at a time and awards no points for the practice catch', () => {
    let timed = begin(createGame(oneDrop(), { ...FAST_PRACTICE, unitXs: [1, 0.5] }))
    timed = step(timed, 0.5, ACTIVATION_HOLD_MS)
    expect(timed.game.phase).toBe('practice')

    let maxEggs = 0
    while (timed.game.phase === 'practice' && timed.now < 2_000) {
      timed = step(timed, 0.5, timed.now + 20, 20)
      maxEggs = Math.max(maxEggs, timed.game.eggs.length)
    }

    expect(maxEggs).toBe(1)
    expect(timed.game.practiceDrops).toBe(2)
    expect(timed.game.phase).toBe('countdown')
    expect(timed.game.eggs).toHaveLength(0)
    expect(timed.game.catches).toBe(0)
    expect(scoreOf(timed.game)).toBe(0)
    expect(timed.game.effects).toContainEqual(expect.objectContaining({ type: 'catch', kind: 'normal', points: 0 }))
    expect(timed.game.effects.filter((effect) => effect.type === 'catch').every((effect) => effect.kind === 'normal'))
      .toBe(true)
  })

  it('starts play with zero catches after a three-second countdown', () => {
    let timed = begin(createGame(oneDrop(), FAST_PRACTICE))
    timed = step(timed, 0.5, ACTIVATION_HOLD_MS)
    expect(timed.game.phase).toBe('practice')
    timed = step(timed, 0.5, 600)
    expect(timed.game.phase).toBe('countdown')
    const countdownStart = timed.now

    timed = step(timed, 0.5, countdownStart + 2_999)
    expect(timed.game.phase).toBe('countdown')
    timed = step(timed, 0.5, countdownStart + 3_000, 1)
    expect(timed.game.phase).toBe('play')
    expect(timed.game.catches).toBe(0)
    expect(remainingPlayMs(timed.game)).toBe(PLAY_DURATION_MS)
  })

  it('returns to Ready when tracking is lost during practice or the countdown', () => {
    let practice = begin(createGame(oneDrop(), FAST_PRACTICE))
    practice = step(practice, 0.5, ACTIVATION_HOLD_MS)
    practice = step(practice, null, 750)
    expect(practice.game.phase).toBe('ready')
    expect(practice.game.eggs).toHaveLength(0)

    let countdown = begin(createGame(oneDrop(), FAST_PRACTICE))
    countdown = step(countdown, 0.5, ACTIVATION_HOLD_MS)
    countdown = step(countdown, 0.5, 600)
    expect(countdown.game.phase).toBe('countdown')
    countdown = step(countdown, null, 850)
    expect(countdown.game.phase).toBe('ready')
  })

  it('awards 10 points per catch during play', () => {
    const pattern: DropPattern = {
      cycleMs: 120_000,
      drops: [
        { atMs: 0, unitX: 0.5, fallMs: 400 },
        { atMs: 500, unitX: 0.5, fallMs: 400 },
        { atMs: 1_000, unitX: 1, fallMs: 400 },
      ],
    }
    let timed = startPlay(pattern)

    timed = step(timed, 0.5, timed.now + 1_500)

    expect(timed.game.catches).toBe(2)
    expect(scoreOf(timed.game)).toBe(20)
    expect(timed.game.effects.filter((effect) => effect.type === 'catch').every((effect) => effect.points === 10))
      .toBe(true)
  })

  it('keeps the round and egg simulation running during tracking loss, holding the basket until input returns', () => {
    const pattern: DropPattern = {
      cycleMs: 120_000,
      drops: [
        { atMs: 0, unitX: 0.5, fallMs: 1_000 },
        { atMs: 500, unitX: 0.75, fallMs: 1_000 },
      ],
    }
    let timed = startPlay(pattern)
    const basketBeforeLoss = timed.game.basketCenterX
    const clockBeforeLoss = timed.game.playClockMs

    timed = step(timed, null, timed.now + 600)

    expect(timed.game.phase).toBe('play')
    expect(timed.game.trackingStatus).toBe('lost')
    expect(timed.game.playClockMs).toBe(clockBeforeLoss + 600)
    expect(timed.game.basketCenterX).toBe(basketBeforeLoss)
    expect(timed.game.eggs.map((egg) => egg.id)).toContain(1)

    timed = step(timed, 0.8, timed.now + 50)
    expect(timed.game.phase).toBe('play')
    expect(timed.game.basketCenterX).toBe(basketCenterFromUnit(0.8))
  })

  it('does not interpolate the recovery movement into a false rim catch', () => {
    const unitX = (540 - BASKET_WIDTH / 2) / (WORLD_WIDTH - BASKET_WIDTH)
    let timed = startPlay(oneDrop(934, unitX))
    const playStartedAt = timed.now
    timed = step(timed, 0.5, playStartedAt + 650)
    timed = step(timed, null, playStartedAt + 850)
    expect(timed.game.trackingStatus).toBe('tracking')

    timed = step(timed, unitX, playStartedAt + 950, 100)

    expect(timed.game.phase).toBe('play')
    expect(timed.game.basketCenterX).toBe(basketCenterFromUnit(unitX))
    expect(timed.game.catches).toBe(0)
  })

  it('counts catches before 60 seconds and freezes results at the exact cutoff', () => {
    const pattern: DropPattern = {
      cycleMs: 120_000,
      drops: [
        { atMs: 59_500, unitX: 0.5, fallMs: 444 },
        { atMs: 59_600, unitX: 0.5, fallMs: 444 },
      ],
    }
    let timed = startPlay(pattern)
    const playStart = timed.now

    timed = step(timed, 0.5, playStart + 59_950)
    expect(timed.game.catches).toBe(1)
    expect(timed.game.phase).toBe('play')

    timed = step(timed, 0.5, playStart + 60_000)
    expect(timed.game.phase).toBe('results')
    expect(timed.game.playClockMs).toBe(PLAY_DURATION_MS)
    expect(timed.game.catches).toBe(1)
    expect(scoreOf(timed.game)).toBe(10)
    expect(remainingPlayMs(timed.game)).toBe(0)
    expect(timed.game.eggs).toHaveLength(0)

    timed = step(timed, 0.5, playStart + 61_000)
    expect(timed.game.catches).toBe(1)
  })

  it('ends on elapsed round time with bounded simulation and excludes a cutoff-step catch', () => {
    const pattern: DropPattern = {
      cycleMs: 120_000,
      drops: [{ atMs: PLAY_DURATION_MS, unitX: 0.5, fallMs: 1_000 }],
    }
    let timed = startPlay(pattern)
    const playStart = timed.now
    const lastBeforeCutoff = playStart + PLAY_DURATION_MS - 250
    while (timed.now < lastBeforeCutoff) {
      const nextTime = Math.min(lastBeforeCutoff, timed.now + 250)
      const previousClock = timed.game.playClockMs
      timed.game = updateGame(timed.game, 0.5, nextTime)
      expect(timed.game.playClockMs - previousClock).toBeLessThanOrEqual(100)
      timed.now = nextTime
    }

    const previousClock = timed.game.playClockMs
    const rimCrossingFallMs = 100 * (BREAK_Y - EGG_SPAWN_Y) / (BASKET_RIM_Y - EGG_SPAWN_Y)
    timed.game = {
      ...timed.game,
      eggs: [{
        id: 99,
        x: timed.game.basketCenterX,
        spawnAt: previousClock,
        fallMs: rimCrossingFallMs,
        kind: 'normal',
      }],
    }
    timed.game = updateGame(timed.game, 0.5, timed.now + 250)

    expect(timed.game.phase).toBe('results')
    expect(timed.game.roundElapsedMs).toBe(PLAY_DURATION_MS)
    expect(timed.game.playClockMs - previousClock).toBeLessThanOrEqual(100)
    expect(timed.game.catches).toBe(0)
  })

  it('shows results for five seconds, then resets cleanly for consecutive rounds', () => {
    const pattern: DropPattern = { cycleMs: 120_000, drops: [{ atMs: 59_000, unitX: 0.5, fallMs: 444 }] }
    let timed = startPlay(pattern)

    for (let round = 0; round < 2; round += 1) {
      timed = step(timed, 0.5, timed.now + PLAY_DURATION_MS)
      expect(timed.game.phase).toBe('results')
      expect(timed.game.catches).toBe(1)
      const resultsAt = timed.now

      timed = step(timed, 0.5, resultsAt + 4_950)
      expect(timed.game.phase).toBe('results')
      timed = step(timed, 0.5, resultsAt + 5_000)

      expect(timed.game.phase).toBe('ready')
      expect(timed.game.catches).toBe(0)
      expect(timed.game.eggs).toHaveLength(0)
      expect(timed.game.effects).toHaveLength(0)
      expect(timed.game.trackingStatus).toBe('searching')
      expect(timed.game.basketCenterX).toBe(WORLD_WIDTH / 2)

      timed = step(timed, 0.5, timed.now + ACTIVATION_HOLD_MS, 50, false)
      expect(timed.game.phase).toBe('ready')
      timed = playFrom(timed.game, timed.now + 50)
      expect(timed.game.catches).toBe(0)
      expect(timed.game.playClockMs).toBe(0)
    }
  })
})
