import { clamp, CONTROL_MAX_X, CONTROL_MIN_X } from '../../platform/hand'
import type { HandInput, Point2D } from '../../platform/mini-game'
import {
  ACTIVATION_HOLD_MS,
  updateActivation,
  updateTrackingStatus,
  type TrackingStatus,
} from '../../platform/tracking'
import {
  DEFAULT_TARGET_PATTERN,
  practicePosition,
  targetPositionAt,
  type TargetPattern,
} from './pattern'

export const WORLD_WIDTH = 640
export const WORLD_HEIGHT = 480
export const TARGET_DIAMETER = 72
export const TARGET_RADIUS = TARGET_DIAMETER / 2
export const TARGET_LIFETIME_MS = 2_000
export const SPAWN_DELAY_MS = 150
export const COUNTDOWN_MS = 3_000
export const PLAY_DURATION_MS = 60_000
export const RESUME_COUNTDOWN_MS = 2_000
export const PAUSE_RESET_MS = 10_000
export const RESULTS_MS = 5_000

const MAX_SIMULATION_STEP_MS = 100

export type GamePhase = 'ready' | 'practice' | 'countdown' | 'play' | 'paused' | 'resuming' | 'results'

export interface BugTarget extends Point2D {
  id: number
  spawnAt: number
  expiresAt: number | null
  armed: boolean
}

export interface GameState {
  phase: GamePhase
  phaseStartedAt: number | null
  trackingStatus: TrackingStatus
  acquisitionStartedAt: number | null
  activationStartedAt: number | null
  lastSampleAt: number | null
  lastUpdateAt: number | null
  crosshair: Point2D | null
  playClockMs: number
  target: BugTarget | null
  targetIndex: number
  nextSpawnAt: number
  sweepFrom: Point2D | null
  score: number
  catches: number
  streak: number
  longestStreak: number
  pattern: TargetPattern
}

export function crosshairFromFingertip(point: Point2D): Point2D | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null
  const activeRange = CONTROL_MAX_X - CONTROL_MIN_X
  return {
    x: WORLD_WIDTH * clamp((CONTROL_MAX_X - point.x) / activeRange),
    y: WORLD_HEIGHT * clamp((point.y - CONTROL_MIN_X) / activeRange),
  }
}

function insideTarget(point: Point2D, target: Point2D, radius: number): boolean {
  const dx = point.x - target.x
  const dy = point.y - target.y
  return dx * dx + dy * dy <= radius * radius
}

export function segmentHitsCircle(from: Point2D, to: Point2D, center: Point2D, radius: number): boolean {
  if (![from.x, from.y, to.x, to.y, center.x, center.y, radius].every(Number.isFinite) || radius < 0) return false
  const dx = to.x - from.x
  const dy = to.y - from.y
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return insideTarget(from, center, radius)

  const progress = clamp(((center.x - from.x) * dx + (center.y - from.y) * dy) / lengthSquared)
  const closestX = from.x + progress * dx
  const closestY = from.y + progress * dy
  return insideTarget({ x: closestX, y: closestY }, center, radius)
}

function createTarget(
  id: number,
  point: Point2D,
  spawnAt: number,
  expiresAt: number | null,
  baseline: Point2D | null,
): BugTarget {
  return {
    id,
    x: point.x,
    y: point.y,
    spawnAt,
    expiresAt,
    armed: baseline === null || !insideTarget(baseline, point, TARGET_RADIUS),
  }
}

function clearRound(state: GameState): GameState {
  return {
    ...state,
    activationStartedAt: null,
    playClockMs: 0,
    target: null,
    targetIndex: 0,
    nextSpawnAt: 0,
    sweepFrom: null,
    score: 0,
    catches: 0,
    streak: 0,
    longestStreak: 0,
  }
}

function enterReady(state: GameState, nowMs: number): GameState {
  return {
    ...clearRound(state),
    phase: 'ready',
    phaseStartedAt: nowMs,
    crosshair: null,
    sweepFrom: null,
  }
}

interface TargetSample {
  target: BugTarget
  hit: boolean
}

function sampleTarget(target: BugTarget, previous: Point2D | null, current: Point2D): TargetSample {
  const currentlyInside = insideTarget(current, target, TARGET_RADIUS)
  if (!target.armed) {
    return {
      target: currentlyInside ? target : { ...target, armed: true },
      hit: false,
    }
  }
  if (previous === null) {
    return {
      target: currentlyInside ? { ...target, armed: false } : target,
      hit: false,
    }
  }
  return { target, hit: segmentHitsCircle(previous, current, target, TARGET_RADIUS) }
}

export function createGame(pattern: TargetPattern = DEFAULT_TARGET_PATTERN): GameState {
  return {
    phase: 'ready',
    phaseStartedAt: null,
    trackingStatus: 'searching',
    acquisitionStartedAt: null,
    activationStartedAt: null,
    lastSampleAt: null,
    lastUpdateAt: null,
    crosshair: null,
    playClockMs: 0,
    target: null,
    targetIndex: 0,
    nextSpawnAt: 0,
    sweepFrom: null,
    score: 0,
    catches: 0,
    streak: 0,
    longestStreak: 0,
    pattern,
  }
}

export function resetGame(state?: Pick<GameState, 'pattern'>): GameState {
  return createGame(state?.pattern ?? DEFAULT_TARGET_PATTERN)
}

export function resumeGame(state: GameState): GameState {
  return state.sweepFrom === null ? state : { ...state, sweepFrom: null }
}

function updatePlay(state: GameState, next: GameState, hasFreshSample: boolean, wasTracking: boolean, nowMs: number, stepMs: number): GameState {
  const toClock = Math.min(PLAY_DURATION_MS, state.playClockMs + (wasTracking ? stepMs : 0))
  const advanced: GameState = { ...next, playClockMs: toClock }

  if (toClock >= PLAY_DURATION_MS) {
    return { ...advanced, phase: 'results', phaseStartedAt: nowMs, target: null, sweepFrom: null }
  }

  let target = state.target
  let targetIndex = state.targetIndex
  let nextSpawnAt = state.nextSpawnAt
  let streak = state.streak
  let spawned = false
  let sweepFrom = next.sweepFrom

  if (target !== null && target.expiresAt !== null && toClock >= target.expiresAt) {
    nextSpawnAt = target.expiresAt + SPAWN_DELAY_MS
    target = null
    streak = 0
    sweepFrom = null
  }

  if (target === null && nextSpawnAt <= toClock) {
    const baseline = state.sweepFrom ?? state.crosshair
    target = createTarget(
      targetIndex,
      targetPositionAt(state.pattern, targetIndex),
      nextSpawnAt,
      nextSpawnAt + TARGET_LIFETIME_MS,
      baseline,
    )
    targetIndex += 1
    nextSpawnAt = Number.POSITIVE_INFINITY
    spawned = true
  }

  let score = state.score
  let catches = state.catches
  let longestStreak = state.longestStreak
  const current = next.crosshair
  if (hasFreshSample && current !== null && target !== null) {
    const sample = sampleTarget(target, spawned ? null : wasTracking ? state.sweepFrom : null, current)
    target = sample.target
    if (sample.hit) {
      score += 10
      catches += 1
      streak += 1
      longestStreak = Math.max(longestStreak, streak)
      nextSpawnAt = toClock + SPAWN_DELAY_MS
      target = null
      sweepFrom = null
    }
    if (!sample.hit) sweepFrom = current
  } else if (hasFreshSample && current !== null) {
    sweepFrom = current
  }

  return {
    ...advanced,
    target,
    targetIndex,
    nextSpawnAt,
    sweepFrom,
    score,
    catches,
    streak,
    longestStreak,
  }
}

export function updateGame(state: GameState, input: HandInput | null, nowMs: number): GameState {
  const fingertip = input?.fingertip ?? null
  const hasValidSample = fingertip !== null && Number.isFinite(fingertip.x) && Number.isFinite(fingertip.y)
  const tracking = updateTrackingStatus(state, hasValidSample, nowMs)
  const wasTracking = state.trackingStatus === 'tracking'
  const isTracking = tracking.trackingStatus === 'tracking'
  const stepMs = state.lastUpdateAt === null
    ? 0
    : Math.max(0, Math.min(MAX_SIMULATION_STEP_MS, nowMs - state.lastUpdateAt))
  const crosshair = hasValidSample && isTracking
    ? crosshairFromFingertip(fingertip)
    : isTracking ? state.crosshair : null
  const next: GameState = {
    ...state,
    ...tracking,
    activationStartedAt: state.phase === 'ready'
      ? updateActivation(state.activationStartedAt, hasValidSample, input?.thumbsUp, tracking.lastSampleAt, nowMs)
      : null,
    lastUpdateAt: nowMs,
    crosshair,
    sweepFrom: isTracking && wasTracking && (input === null || hasValidSample) ? state.sweepFrom : null,
  }
  const phaseAgeMs = nowMs - (state.phaseStartedAt ?? nowMs)
  const hasFreshSample = input !== null && hasValidSample && isTracking

  switch (state.phase) {
    case 'ready':
      if (
        isTracking &&
        next.activationStartedAt !== null &&
        nowMs - next.activationStartedAt >= ACTIVATION_HOLD_MS
      ) {
        const point = next.crosshair ?? { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 }
        const practiceTarget = practicePosition(point)
        return {
          ...clearRound(next),
          phase: 'practice',
          phaseStartedAt: nowMs,
          crosshair: point,
          target: createTarget(-1, practiceTarget, 0, null, point),
        }
      }
      return { ...next, crosshair: isTracking ? crosshair : null, sweepFrom: null }

    case 'practice': {
      if (!isTracking) return enterReady(next, nowMs)
      if (input === null) return { ...next, sweepFrom: state.sweepFrom }
      if (!hasFreshSample || next.crosshair === null || state.target === null) return { ...next, sweepFrom: null }
      const sample = sampleTarget(state.target, wasTracking ? state.sweepFrom : null, next.crosshair)
      if (sample.hit) {
        return {
          ...next,
          phase: 'countdown',
          phaseStartedAt: nowMs,
          playClockMs: 0,
          target: null,
          nextSpawnAt: 0,
          sweepFrom: null,
          score: 0,
          catches: 0,
          streak: 0,
          longestStreak: 0,
        }
      }
      return { ...next, target: sample.target, sweepFrom: next.crosshair }
    }

    case 'countdown':
      if (!isTracking) return enterReady(next, nowMs)
      if (phaseAgeMs >= COUNTDOWN_MS) {
        const target = createTarget(
          0,
          targetPositionAt(state.pattern, 0),
          0,
          TARGET_LIFETIME_MS,
          next.crosshair,
        )
        return {
          ...next,
          phase: 'play',
          phaseStartedAt: nowMs,
          playClockMs: 0,
          target,
          targetIndex: 1,
          nextSpawnAt: Number.POSITIVE_INFINITY,
          sweepFrom: null,
          score: 0,
          catches: 0,
          streak: 0,
          longestStreak: 0,
        }
      }
      return { ...next, sweepFrom: null }

    case 'play':
      if (!isTracking) return { ...next, phase: 'paused', phaseStartedAt: nowMs, sweepFrom: null }
      return updatePlay(state, next, hasFreshSample, wasTracking, nowMs, stepMs)

    case 'paused':
      if (isTracking) {
        return {
          ...next,
          phase: 'resuming',
          phaseStartedAt: nowMs,
          sweepFrom: null,
          target: next.crosshair !== null && state.target !== null
            ? { ...state.target, armed: !insideTarget(next.crosshair, state.target, TARGET_RADIUS) }
            : state.target,
        }
      }
      if (!hasValidSample && phaseAgeMs >= PAUSE_RESET_MS) return enterReady(next, nowMs)
      return { ...next, phaseStartedAt: hasValidSample ? nowMs : state.phaseStartedAt, sweepFrom: null }

    case 'resuming':
      if (!isTracking) return { ...next, phase: 'paused', phaseStartedAt: nowMs, sweepFrom: null }
      if (phaseAgeMs >= RESUME_COUNTDOWN_MS) {
        return {
          ...next,
          phase: 'play',
          phaseStartedAt: nowMs,
          sweepFrom: null,
          target: next.crosshair !== null && state.target !== null
            ? { ...state.target, armed: !insideTarget(next.crosshair, state.target, TARGET_RADIUS) }
            : state.target,
        }
      }
      return { ...next, sweepFrom: null }

    case 'results':
      if (phaseAgeMs >= RESULTS_MS) return resetGame(state)
      return { ...next, sweepFrom: null }
  }
}

export function activationProgress(state: GameState): number {
  if (state.phase !== 'ready' || state.activationStartedAt === null || state.lastUpdateAt === null) return 0
  return Math.min(1, Math.max(0, (state.lastUpdateAt - state.activationStartedAt) / ACTIVATION_HOLD_MS))
}

export function phaseRemainingMs(state: GameState): number {
  const duration = state.phase === 'countdown'
    ? COUNTDOWN_MS
    : state.phase === 'resuming'
      ? RESUME_COUNTDOWN_MS
      : state.phase === 'paused'
        ? PAUSE_RESET_MS
        : state.phase === 'results' ? RESULTS_MS : 0
  if (duration === 0) return 0
  const phaseStartedAt = state.phaseStartedAt ?? 0
  const currentTime = state.lastUpdateAt ?? phaseStartedAt
  return Math.max(0, duration - (currentTime - phaseStartedAt))
}

export function remainingPlayMs(state: GameState): number {
  return Math.max(0, PLAY_DURATION_MS - state.playClockMs)
}

export function targetLifeFraction(target: BugTarget, playClockMs: number): number {
  if (target.expiresAt === null) return 1
  return clamp((target.expiresAt - playClockMs) / TARGET_LIFETIME_MS)
}