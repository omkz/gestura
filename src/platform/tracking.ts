export const ACQUISITION_MS = 300
export const ACTIVATION_HOLD_MS = 500
export const TRACKING_LOSS_MS = 250

export type TrackingStatus = 'searching' | 'tracking' | 'lost'

export interface TrackingState {
  trackingStatus: TrackingStatus
  acquisitionStartedAt: number | null
  lastSampleAt: number | null
}

export type TrackingFields = Pick<TrackingState, 'trackingStatus' | 'acquisitionStartedAt' | 'lastSampleAt'>

export function updateTrackingStatus(state: TrackingState, hasValidSample: boolean, nowMs: number): TrackingFields {
  let { trackingStatus, acquisitionStartedAt, lastSampleAt } = state

  if (hasValidSample) {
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
    }
  } else if (lastSampleAt !== null && nowMs - lastSampleAt >= TRACKING_LOSS_MS) {
    if (trackingStatus === 'tracking' || acquisitionStartedAt !== null) trackingStatus = 'lost'
    acquisitionStartedAt = null
    lastSampleAt = null
  }

  return { trackingStatus, acquisitionStartedAt, lastSampleAt }
}

export function updateActivation(
  activationStartedAt: number | null,
  hasValidSample: boolean,
  thumbsUp: boolean | undefined,
  lastSampleAt: number | null,
  nowMs: number,
): number | null {
  if (thumbsUp !== undefined) {
    activationStartedAt = hasValidSample && thumbsUp
      ? activationStartedAt ?? nowMs
      : null
  }
  if (lastSampleAt === null) activationStartedAt = null
  return activationStartedAt
}