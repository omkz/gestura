import {
  DEFAULT_PATTERN,
  DEFAULT_PRACTICE,
  dropAt,
  practiceUnitX,
  type DropKind,
  type DropPattern,
  type PracticeSettings,
} from './pattern'
import { TRACKING_LOSS_MS } from '../../platform/hand'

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

export const PLAY_DURATION_MS = 60_000
export const COUNTDOWN_MS = 3_000
export const RESUME_COUNTDOWN_MS = 2_000
export const PAUSE_RESET_MS = 10_000
export const RESULTS_MS = 5_000
export const ACTIVATION_HOLD_MS = 500
export const POINTS_BY_KIND: Readonly<Record<DropKind, number>> = {
  normal: 10,
  golden: 30,
  bomb: -20,
}

export type TrackingStatus = 'searching' | 'tracking' | 'lost'
export type GamePhase = 'ready' | 'practice' | 'countdown' | 'play' | 'paused' | 'resuming' | 'results'

export interface Egg {
  id: number
  x: number
  spawnAt: number
  fallMs: number
  kind: DropKind
}

export interface GameEffect {
  type: 'catch' | 'break'
  x: number
  y: number
  atMs: number
  basketCenterX: number
  points: number
  kind: DropKind
}

export interface GameState {
  phase: GamePhase
  phaseStartedAt: number | null
  basketCenterX: number
  trackingStatus: TrackingStatus
  acquisitionStartedAt: number | null
  activationStartedAt: number | null
  lastSampleAt: number | null
  lastUpdateAt: number | null
  playClockMs: number
  effectClockMs: number
  nextDropIndex: number
  practiceDrops: number
  nextPracticeAt: number
  catches: number
  score: number
  pattern: DropPattern
  practice: PracticeSettings
  eggs: Egg[]
  effects: GameEffect[]
}

const ACQUISITION_MS = 300
const MAX_SIMULATION_STEP_MS = 100

type TrackingUpdate = Pick<GameState, 'basketCenterX' | 'trackingStatus' | 'acquisitionStartedAt' | 'lastSampleAt'>

interface EggStep {
  eggs: Egg[]
  effects: GameEffect[]
  caught: number
  hits: { atMs: number; effect: GameEffect }[]
  lastBreakAt: number | null
}

export function basketCenterFromUnit(unitX: number): number {
  const unit = Math.min(1, Math.max(0, unitX))
  const halfBasket = BASKET_WIDTH / 2
  return halfBasket + unit * (WORLD_WIDTH - BASKET_WIDTH)
}

export function createGame(
  pattern: DropPattern = DEFAULT_PATTERN,
  practice: PracticeSettings = DEFAULT_PRACTICE,
): GameState {
  return {
    phase: 'ready',
    phaseStartedAt: null,
    basketCenterX: WORLD_WIDTH / 2,
    trackingStatus: 'searching',
    acquisitionStartedAt: null,
    activationStartedAt: null,
    lastSampleAt: null,
    lastUpdateAt: null,
    playClockMs: 0,
    effectClockMs: 0,
    nextDropIndex: 0,
    practiceDrops: 0,
    nextPracticeAt: practice.firstDelayMs,
    catches: 0,
    score: 0,
    pattern,
    practice,
    eggs: [],
    effects: [],
  }
}

function updateTracking(state: GameState, sample: number | null, nowMs: number): TrackingUpdate {
  let { basketCenterX, trackingStatus, acquisitionStartedAt, lastSampleAt } = state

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

  return { basketCenterX, trackingStatus, acquisitionStartedAt, lastSampleAt }
}

function rimCrossingTime(egg: Egg): number {
  return egg.spawnAt + egg.fallMs * (BASKET_RIM_Y - EGG_SPAWN_Y) / (BREAK_Y - EGG_SPAWN_Y)
}

function stepEggs(
  eggs: readonly Egg[],
  fromClock: number,
  toClock: number,
  fromBasketX: number,
  toBasketX: number,
  effectClockAtFrom: number,
  practice: boolean,
  catchBefore: number,
): EggStep {
  const elapsedMs = toClock - fromClock
  const remaining: Egg[] = []
  const effects: GameEffect[] = []
  const hits: { atMs: number; effect: GameEffect }[] = []
  let caught = 0
  let lastBreakAt: number | null = null

  for (const egg of eggs) {
    const rimCrossingAt = rimCrossingTime(egg)
    const crossingStart = Math.max(fromClock, egg.spawnAt)
    const crossedRim = rimCrossingAt > crossingStart && rimCrossingAt <= toClock && rimCrossingAt < catchBefore

    if (crossedRim) {
      const crossingProgress = elapsedMs > 0 ? (rimCrossingAt - fromClock) / elapsedMs : 1
      const crossingBasketX = fromBasketX + (toBasketX - fromBasketX) * crossingProgress
      if (Math.abs(egg.x - crossingBasketX) <= BASKET_OPENING_HALF_WIDTH) {
        const points = practice ? 0 : POINTS_BY_KIND[egg.kind]
        if (egg.kind !== 'bomb') caught += 1
        const effect: GameEffect = {
          type: 'catch',
          x: egg.x,
          y: BASKET_RIM_Y,
          atMs: effectClockAtFrom + rimCrossingAt - fromClock,
          basketCenterX: crossingBasketX,
          points,
          kind: egg.kind,
        }
        hits.push({ atMs: rimCrossingAt, effect })
        effects.push(effect)
        continue
      }
    }

    const groundAt = egg.spawnAt + egg.fallMs
    if (toClock >= groundAt) {
      lastBreakAt = Math.max(lastBreakAt ?? groundAt, groundAt)
      effects.push({
        type: 'break',
        x: egg.x,
        y: BREAK_Y,
        atMs: effectClockAtFrom + groundAt - fromClock,
        basketCenterX: toBasketX,
        points: 0,
        kind: egg.kind,
      })
    } else {
      remaining.push(egg)
    }
  }

  return { eggs: remaining, effects, caught, hits, lastBreakAt }
}

function clearRound(state: GameState): GameState {
  return {
    ...state,
    basketCenterX: WORLD_WIDTH / 2,
    activationStartedAt: null,
    playClockMs: 0,
    nextDropIndex: 0,
    practiceDrops: 0,
    nextPracticeAt: state.practice.firstDelayMs,
    catches: 0,
    score: 0,
    eggs: [],
    effects: [],
  }
}

function enterReady(state: GameState, nowMs: number): GameState {
  return { ...clearRound(state), phase: 'ready', phaseStartedAt: nowMs }
}

function advancePractice(state: GameState, next: GameState, stepMs: number, nowMs: number): GameState {
  const fromClock = state.playClockMs
  const toClock = fromClock + stepMs
  let eggs = state.eggs
  let practiceDrops = state.practiceDrops

  if (eggs.length === 0 && state.nextPracticeAt <= toClock) {
    eggs = [{
      id: practiceDrops,
      x: basketCenterFromUnit(practiceUnitX(state.practice, practiceDrops)),
      spawnAt: state.nextPracticeAt,
      fallMs: state.practice.fallMs,
      kind: 'normal',
    }]
    practiceDrops += 1
  }

  const step = stepEggs(
    eggs,
    fromClock,
    toClock,
    state.basketCenterX,
    next.basketCenterX,
    state.effectClockMs,
    true,
    Number.POSITIVE_INFINITY,
  )
  const effects = [...next.effects, ...step.effects]

  if (step.caught > 0) {
    return {
      ...next,
      phase: 'countdown',
      phaseStartedAt: nowMs,
      playClockMs: 0,
      practiceDrops,
      eggs: [],
      effects,
    }
  }

  return {
    ...next,
    playClockMs: toClock,
    practiceDrops,
    nextPracticeAt: step.lastBreakAt === null ? state.nextPracticeAt : step.lastBreakAt + state.practice.gapMs,
    eggs: step.eggs,
    effects,
  }
}

function advancePlay(state: GameState, next: GameState, stepMs: number, nowMs: number): GameState {
  const fromClock = state.playClockMs
  const toClock = fromClock + Math.min(stepMs, PLAY_DURATION_MS - fromClock)
  const eggs = state.eggs.slice()
  let nextDropIndex = state.nextDropIndex

  while (dropAt(state.pattern, nextDropIndex).spawnAt <= toClock) {
    const drop = dropAt(state.pattern, nextDropIndex)
    eggs.push({
      id: nextDropIndex,
      x: basketCenterFromUnit(drop.unitX),
      spawnAt: drop.spawnAt,
      fallMs: drop.fallMs,
      kind: drop.kind,
    })
    nextDropIndex += 1
  }

  const step = stepEggs(
    eggs,
    fromClock,
    toClock,
    state.basketCenterX,
    next.basketCenterX,
    state.effectClockMs,
    false,
    PLAY_DURATION_MS,
  )
  let score = state.score
  step.hits.sort((a, b) => a.atMs - b.atMs)
  for (const hit of step.hits) {
    const updatedScore = Math.max(0, score + hit.effect.points)
    hit.effect.points = updatedScore - score
    score = updatedScore
  }
  const advanced: GameState = {
    ...next,
    playClockMs: toClock,
    nextDropIndex,
    catches: state.catches + step.caught,
    score,
    eggs: step.eggs,
    effects: step.effects.length > 0 ? next.effects.concat(step.effects) : next.effects,
  }

  if (toClock >= PLAY_DURATION_MS) {
    return { ...advanced, phase: 'results', phaseStartedAt: nowMs, eggs: [] }
  }
  return advanced
}

export function updateGame(state: GameState, sample: number | null, nowMs: number, thumbsUp?: boolean): GameState {
  const tracking = updateTracking(state, sample, nowMs)
  const wasTracking = state.trackingStatus === 'tracking'
  const isTracking = tracking.trackingStatus === 'tracking'
  const stepMs = state.lastUpdateAt === null
    ? 0
    : Math.max(0, Math.min(MAX_SIMULATION_STEP_MS, nowMs - state.lastUpdateAt))
  const effectClockMs = state.effectClockMs + stepMs
  const next: GameState = {
    ...state,
    ...tracking,
    lastUpdateAt: nowMs,
    effectClockMs,
    effects: state.effects.some((effect) => effectClockMs - effect.atMs >= EFFECT_DURATION_MS)
      ? state.effects.filter((effect) => effectClockMs - effect.atMs < EFFECT_DURATION_MS)
      : state.effects,
  }
  const phaseAgeMs = nowMs - (state.phaseStartedAt ?? nowMs)

  switch (state.phase) {
    case 'ready':
      {
        const validSample = sample !== null && Number.isFinite(sample)
        let activationStartedAt = next.activationStartedAt
        if (thumbsUp !== undefined) {
          activationStartedAt = validSample && thumbsUp
            ? activationStartedAt ?? nowMs
            : null
        }
        if (tracking.lastSampleAt === null) activationStartedAt = null
        if (
          isTracking &&
          activationStartedAt !== null &&
          nowMs - activationStartedAt >= ACTIVATION_HOLD_MS
        ) {
          return {
            ...clearRound(next),
            basketCenterX: tracking.basketCenterX,
            phase: 'practice',
            phaseStartedAt: nowMs,
            activationStartedAt: null,
          }
        }
        return { ...next, activationStartedAt, basketCenterX: WORLD_WIDTH / 2 }
      }

    case 'practice':
      if (!isTracking) return enterReady(next, nowMs)
      return wasTracking ? advancePractice(state, next, stepMs, nowMs) : next

    case 'countdown':
      if (!isTracking) return enterReady(next, nowMs)
      if (phaseAgeMs >= COUNTDOWN_MS) {
        return {
          ...next,
          phase: 'play',
          phaseStartedAt: nowMs,
          playClockMs: 0,
          nextDropIndex: 0,
          catches: 0,
          eggs: [],
        }
      }
      return next

    case 'play':
      if (!isTracking) {
        return { ...next, basketCenterX: state.basketCenterX, phase: 'paused', phaseStartedAt: nowMs }
      }
      return wasTracking ? advancePlay(state, next, stepMs, nowMs) : next

    case 'paused': {
      if (isTracking) return { ...next, phase: 'resuming', phaseStartedAt: nowMs }
      const sawHand = sample !== null && Number.isFinite(sample)
      if (!sawHand && phaseAgeMs >= PAUSE_RESET_MS) return enterReady(next, nowMs)
      return { ...next, basketCenterX: state.basketCenterX, phaseStartedAt: sawHand ? nowMs : state.phaseStartedAt }
    }

    case 'resuming':
      if (!isTracking) {
        return { ...next, basketCenterX: state.basketCenterX, phase: 'paused', phaseStartedAt: nowMs }
      }
      if (phaseAgeMs >= RESUME_COUNTDOWN_MS) return { ...next, phase: 'play', phaseStartedAt: nowMs }
      return next

    case 'results':
      if (phaseAgeMs >= RESULTS_MS) return resetGame(state)
      return { ...next, basketCenterX: state.basketCenterX }
  }
}

export function activationProgress(state: GameState): number {
  if (state.phase !== 'ready' || state.activationStartedAt === null || state.lastUpdateAt === null) return 0
  return Math.min(1, Math.max(0, (state.lastUpdateAt - state.activationStartedAt) / ACTIVATION_HOLD_MS))
}

export function scoreOf(state: GameState): number {
  return state.score
}

export function remainingPlayMs(state: GameState): number {
  return Math.max(0, PLAY_DURATION_MS - state.playClockMs)
}

export function phaseRemainingMs(state: GameState): number {
  const durations: Partial<Record<GamePhase, number>> = {
    countdown: COUNTDOWN_MS,
    resuming: RESUME_COUNTDOWN_MS,
    paused: PAUSE_RESET_MS,
    results: RESULTS_MS,
  }
  const duration = durations[state.phase]
  if (duration === undefined || state.phaseStartedAt === null || state.lastUpdateAt === null) return 0
  return Math.max(0, duration - (state.lastUpdateAt - state.phaseStartedAt))
}

export function eggY(egg: Egg, playClockMs: number): number {
  const progress = Math.min(1, Math.max(0, (playClockMs - egg.spawnAt) / egg.fallMs))
  return EGG_SPAWN_Y + progress * (BREAK_Y - EGG_SPAWN_Y)
}

export function resetGame(state: GameState): GameState {
  return createGame(state.pattern, state.practice)
}
