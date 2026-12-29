import type { Point2D } from '../../platform/mini-game'

export interface TargetPattern {
  positions: readonly Point2D[]
}

export const BUG_HUNTER_SEED = 0xB06_2026
export const TARGET_POSITION_COUNT = 48
const TARGET_RADIUS = 36
const MIN_TARGET_DISTANCE = TARGET_RADIUS * 2 + 24
const PRACTICE_POSITIONS: readonly Point2D[] = [
  { x: 90, y: 112 },
  { x: 550, y: 112 },
  { x: 90, y: 400 },
  { x: 550, y: 400 },
]

function seededRandom(seed: number): () => number {
  let value = seed >>> 0
  return () => {
    value += 0x6D2B79F5
    let mixed = value
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

function distanceSquared(first: Point2D, second: Point2D): number {
  const dx = first.x - second.x
  const dy = first.y - second.y
  return dx * dx + dy * dy
}

export function createTargetPattern(seed = BUG_HUNTER_SEED): TargetPattern {
  const random = seededRandom(seed)
  const minimumDistanceSquared = MIN_TARGET_DISTANCE * MIN_TARGET_DISTANCE
  const positions: Point2D[] = []
  let attempts = 0

  while (positions.length < TARGET_POSITION_COUNT) {
    if (attempts > TARGET_POSITION_COUNT * 10_000) {
      throw new Error('Could not generate a separated Bug Hunter target pattern.')
    }
    attempts += 1
    const candidate = {
      x: 36 + random() * (640 - 72),
      y: 88 + random() * (480 - 36 - 88),
    }
    const previous = positions.at(-1)
    if (previous !== undefined && distanceSquared(candidate, previous) < minimumDistanceSquared) continue
    if (
      positions.length === TARGET_POSITION_COUNT - 1 &&
      distanceSquared(candidate, positions[0]!) < minimumDistanceSquared
    ) continue
    positions.push(candidate)
  }

  return { positions }
}

export const DEFAULT_TARGET_PATTERN = createTargetPattern()

export function targetPositionAt(pattern: TargetPattern, index: number): Point2D {
  if (pattern.positions.length === 0) throw new RangeError('A target pattern must contain at least one position.')
  if (!Number.isInteger(index) || index < 0) throw new RangeError('Target index must be a non-negative integer.')
  const point = pattern.positions[index % pattern.positions.length]!
  return { x: point.x, y: point.y }
}

export function practicePosition(crosshair: Point2D): Point2D {
  let best = PRACTICE_POSITIONS[0]!
  for (const candidate of PRACTICE_POSITIONS.slice(1)) {
    if (distanceSquared(candidate, crosshair) > distanceSquared(best, crosshair)) best = candidate
  }
  return { x: best.x, y: best.y }
}