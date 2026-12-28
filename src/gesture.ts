const LANDMARK_COUNT = 21
const COORDINATE_COUNT = LANDMARK_COUNT * 2
const THUMB_UP_COSINE = Math.cos(50 * Math.PI / 180)
const THUMB_UP_SINE = Math.sin(50 * Math.PI / 180)

function distance(landmarks: ArrayLike<number>, first: number, second: number): number {
  const firstOffset = first * 2
  const secondOffset = second * 2
  return Math.hypot(
    landmarks[firstOffset]! - landmarks[secondOffset]!,
    landmarks[firstOffset + 1]! - landmarks[secondOffset + 1]!,
  )
}

export function isThumbsUp(landmarks: ArrayLike<number> | null): boolean {
  if (landmarks === null || landmarks.length < COORDINATE_COUNT) return false
  for (let index = 0; index < COORDINATE_COUNT; index += 1) {
    if (!Number.isFinite(landmarks[index])) return false
  }

  const scale = distance(landmarks, 0, 9)
  const thumbLength = distance(landmarks, 2, 4)
  if (scale < 0.01 || thumbLength < scale * 0.4) return false

  const thumbX = landmarks[8]! - landmarks[4]!
  const thumbY = landmarks[9]! - landmarks[5]!
  if (thumbY >= 0 || -thumbY / thumbLength < THUMB_UP_COSINE || Math.abs(thumbX) / thumbLength > THUMB_UP_SINE) {
    return false
  }

  if (distance(landmarks, 0, 4) <= distance(landmarks, 0, 3)) return false
  const thumbTipY = landmarks[9]!
  for (let index = 5; index < LANDMARK_COUNT; index += 1) {
    if (thumbTipY >= landmarks[index * 2 + 1]!) return false
  }

  if (
    distance(landmarks, 0, 8) >= distance(landmarks, 0, 6) * 1.1 ||
    distance(landmarks, 0, 12) >= distance(landmarks, 0, 10) * 1.1 ||
    distance(landmarks, 0, 16) >= distance(landmarks, 0, 14) * 1.1 ||
    distance(landmarks, 0, 20) >= distance(landmarks, 0, 18) * 1.1
  ) return false

  return true
}