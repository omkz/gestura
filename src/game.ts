export const WORLD_WIDTH = 640
export const WORLD_HEIGHT = 480
export const BASKET_WIDTH = 112

export type TrackingStatus = 'searching' | 'tracking' | 'lost'

export interface GameState {
  basketCenterX: number
  trackingStatus: TrackingStatus
  acquisitionStartedAt: number | null
  lastSampleAt: number | null
}

const ACQUISITION_MS = 300
const TRACKING_LOSS_MS = 250

export function basketCenterFromUnit(unitX: number): number {
  const unit = Math.min(1, Math.max(0, unitX))
  const halfBasket = BASKET_WIDTH / 2
  return halfBasket + unit * (WORLD_WIDTH - BASKET_WIDTH)
}

export function createGame(): GameState {
  return {
    basketCenterX: WORLD_WIDTH / 2,
    trackingStatus: 'searching',
    acquisitionStartedAt: null,
    lastSampleAt: null,
  }
}

export function updateGame(state: GameState, sample: number | null, nowMs: number): GameState {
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

export function resetGame(_state: GameState): GameState {
  return createGame()
}