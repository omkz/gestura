import { clamp, CONTROL_MAX_X, CONTROL_MIN_X } from '../../platform/hand'
import type { HandInput, Point2D } from '../../platform/mini-game'
import { ACTIVATION_HOLD_MS, updateActivation, updateTrackingStatus, type TrackingStatus } from '../../platform/tracking'

export const WORLD_WIDTH = 640
export const WORLD_HEIGHT = 480

export type GamePhase = 'ready' | 'practice'

export interface GameState {
  phase: GamePhase
  trackingStatus: TrackingStatus
  acquisitionStartedAt: number | null
  activationStartedAt: number | null
  lastSampleAt: number | null
  lastUpdateAt: number | null
  crosshair: Point2D | null
}

export function crosshairFromFingertip(point: Point2D): Point2D | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null
  const activeRange = CONTROL_MAX_X - CONTROL_MIN_X
  return {
    x: WORLD_WIDTH * clamp((CONTROL_MAX_X - point.x) / activeRange),
    y: WORLD_HEIGHT * clamp((point.y - CONTROL_MIN_X) / activeRange),
  }
}

export function createGame(): GameState {
  return {
    phase: 'ready',
    trackingStatus: 'searching',
    acquisitionStartedAt: null,
    activationStartedAt: null,
    lastSampleAt: null,
    lastUpdateAt: null,
    crosshair: null,
  }
}

export function resetGame(): GameState {
  return createGame()
}

export function updateGame(state: GameState, input: HandInput | null, nowMs: number): GameState {
  const fingertip = input?.fingertip ?? null
  const hasValidSample = fingertip !== null && Number.isFinite(fingertip.x) && Number.isFinite(fingertip.y)
  const tracking = updateTrackingStatus(state, hasValidSample, nowMs)
  const crosshair = hasValidSample && tracking.trackingStatus === 'tracking'
    ? crosshairFromFingertip(fingertip)
    : tracking.trackingStatus === 'tracking' ? state.crosshair : null
  const activationStartedAt = updateActivation(
    state.activationStartedAt,
    hasValidSample,
    input?.thumbsUp,
    tracking.lastSampleAt,
    nowMs,
  )
  const next: GameState = { ...state, ...tracking, activationStartedAt, lastUpdateAt: nowMs, crosshair }

  if (state.phase === 'ready') {
    if (
      tracking.trackingStatus === 'tracking' &&
      activationStartedAt !== null &&
      nowMs - activationStartedAt >= ACTIVATION_HOLD_MS
    ) {
      return { ...next, phase: 'practice', activationStartedAt: null }
    }
    return next
  }

  if (tracking.trackingStatus !== 'tracking') {
    return { ...next, phase: 'ready', activationStartedAt: null, crosshair: null }
  }
  return next
}

export function activationProgress(state: GameState): number {
  if (state.phase !== 'ready' || state.activationStartedAt === null || state.lastUpdateAt === null) return 0
  return Math.min(1, Math.max(0, (state.lastUpdateAt - state.activationStartedAt) / ACTIVATION_HOLD_MS))
}