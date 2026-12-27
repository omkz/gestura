import { DEFAULT_PATTERN, dropAt, type DropPattern } from './pattern'

export const WORLD_WIDTH = 640
export const WORLD_HEIGHT = 480
export const BASKET_WIDTH = 112
export const GROUND_Y = WORLD_HEIGHT - 54
export const BASKET_RIM_Y = GROUND_Y - 44
export const BASKET_OPENING_HALF_WIDTH = BASKET_WIDTH / 2 - 18
export const EGG_SPAWN_Y = -18
export const EGG_RADIUS = 12
export const BREAK_Y = GROUND_Y
export const EFFECT_DURATION_MS = 700

export type TrackingStatus = 'searching' | 'tracking' | 'lost'

export interface Egg {
  id: number
  x: number
  spawnAt: number
  fallMs: number
}

export interface GameEffect {
  type: 'catch' | 'break'
  x: number
  y: number
  atMs: number
  basketCenterX: number
}

export interface GameState {
  basketCenterX: number
  trackingStatus: TrackingStatus
  acquisitionStartedAt: number | null
  lastSampleAt: number | null
  lastUpdateAt: number | null
  playClockMs: number
  nextDropIndex: number
  pattern: DropPattern
  eggs: Egg[]
  effects: GameEffect[]
}

const ACQUISITION_MS = 300
const TRACKING_LOSS_MS = 250
const MAX_SIMULATION_STEP_MS = 100

export function basketCenterFromUnit(unitX: number): number {
  const unit = Math.min(1, Math.max(0, unitX))
  const halfBasket = BASKET_WIDTH / 2
  return halfBasket + unit * (WORLD_WIDTH - BASKET_WIDTH)
}

export function createGame(pattern: DropPattern = DEFAULT_PATTERN): GameState {
  return {
    basketCenterX: WORLD_WIDTH / 2,
    trackingStatus: 'searching',
    acquisitionStartedAt: null,
    lastSampleAt: null,
    lastUpdateAt: null,
    playClockMs: 0,
    nextDropIndex: 0,
    pattern,
    eggs: [],
    effects: [],
  }
}

export function updateGame(state: GameState, sample: number | null, nowMs: number): GameState {
  let { basketCenterX, trackingStatus, acquisitionStartedAt, lastSampleAt } = state
  const wasTracking = trackingStatus === 'tracking'

  if (sample !== null && Number.isFinite(sample)) {
    if (lastSampleAt === null || nowMs - lastSampleAt >= TRACKING_LOSS_MS) {
      trackingStatus = 'searching'
      acquisitionStartedAt = nowMs
    }

    lastSampleAt = nowMs

    if (
      trackingStatus !== 'tracking' &&
      acquisitionStartedAt !== null &&
      nowMs - acquisitionStartedAt >= ACQUISITION_MS
    ) {
      trackingStatus = 'tracking'
      basketCenterX = basketCenterFromUnit(sample)
    } else if (trackingStatus === 'tracking') {
      basketCenterX = basketCenterFromUnit(sample)
    }
  } else if (lastSampleAt !== null && nowMs - lastSampleAt >= TRACKING_LOSS_MS) {
    if (trackingStatus === 'tracking' || acquisitionStartedAt !== null) {
      trackingStatus = 'lost'
    }
    acquisitionStartedAt = null
    lastSampleAt = null
  }

  const isTracking = trackingStatus === 'tracking'
  const shouldAdvance = wasTracking && isTracking
  const elapsedMs = shouldAdvance && state.lastUpdateAt !== null
    ? Math.max(0, Math.min(MAX_SIMULATION_STEP_MS, nowMs - state.lastUpdateAt))
    : 0
  const previousClock = state.playClockMs
  const playClockMs = previousClock + elapsedMs
  let nextDropIndex = state.nextDropIndex
  let eggs = state.eggs.slice()
  let effects = state.effects.slice()

  if (shouldAdvance) {
    while (dropAt(state.pattern, nextDropIndex).spawnAt <= playClockMs) {
      const drop = dropAt(state.pattern, nextDropIndex)
      eggs.push({
        id: nextDropIndex,
        x: basketCenterFromUnit(drop.unitX),
        spawnAt: drop.spawnAt,
        fallMs: drop.fallMs,
      })
      nextDropIndex += 1
    }

    const remainingEggs: Egg[] = []
    for (const egg of eggs) {
      const rimCrossingAt = egg.spawnAt + egg.fallMs * (BASKET_RIM_Y - EGG_SPAWN_Y) / (BREAK_Y - EGG_SPAWN_Y)
      const crossingStart = Math.max(previousClock, egg.spawnAt)
      const crossedRim = rimCrossingAt > crossingStart && rimCrossingAt <= playClockMs

      if (crossedRim) {
        const crossingProgress = elapsedMs > 0 ? (rimCrossingAt - previousClock) / elapsedMs : 0
        const crossingBasketX = state.basketCenterX + (basketCenterX - state.basketCenterX) * crossingProgress
        if (Math.abs(egg.x - crossingBasketX) <= BASKET_OPENING_HALF_WIDTH) {
          effects.push({
            type: 'catch',
            x: egg.x,
            y: BASKET_RIM_Y,
            atMs: rimCrossingAt,
            basketCenterX: crossingBasketX,
          })
          continue
        }
      }

      const groundAt = egg.spawnAt + egg.fallMs
      if (playClockMs >= groundAt) {
        effects.push({
          type: 'break',
          x: egg.x,
          y: BREAK_Y,
          atMs: groundAt,
          basketCenterX,
        })
      } else {
        remainingEggs.push(egg)
      }
    }
    eggs = remainingEggs
    effects = effects.filter((effect) => playClockMs - effect.atMs < EFFECT_DURATION_MS)
  }

  return {
    basketCenterX,
    trackingStatus,
    acquisitionStartedAt,
    lastSampleAt,
    lastUpdateAt: nowMs,
    playClockMs,
    nextDropIndex,
    pattern: state.pattern,
    eggs,
    effects,
  }
}

export function eggY(egg: Egg, playClockMs: number): number {
  const progress = Math.min(1, Math.max(0, (playClockMs - egg.spawnAt) / egg.fallMs))
  return EGG_SPAWN_Y + progress * (BREAK_Y - EGG_SPAWN_Y)
}

export function resetGame(state: GameState): GameState {
  return createGame(state.pattern)
}