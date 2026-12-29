import type { Point2D } from '../../platform/mini-game'

export interface TargetPattern {
  positions: readonly Point2D[]
}

export const BUG_HUNTER_SEED = 0xB06_2026
export const TARGET_POSITION_COUNT = 48
const TARGET_RADIUS = 36
export const MIN_TARGET_DISTANCE = TARGET_RADIUS * 2 + 24
export const MAX_TARGET_DISTANCE = 320
const MAX_ATTEMPTS_PER_POSITION = 1_000
const FALLBACK_GRID_STEP = 16
const PLAYFIELD_MIN_X = TARGET_RADIUS
const PLAYFIELD_MAX_X = 640 - TARGET_RADIUS
const PLAYFIELD_MIN_Y = 88
const PLAYFIELD_MAX_Y = 480 - TARGET_RADIUS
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

function hasAllowedDistance(first: Point2D, second: Point2D): boolean {
  const distance = distanceSquared(first, second)
  return distance >= MIN_TARGET_DISTANCE * MIN_TARGET_DISTANCE && distance <= MAX_TARGET_DISTANCE * MAX_TARGET_DISTANCE
}

function isValidCandidate(candidate: Point2D, positions: readonly Point2D[]): boolean {
  const previous = positions.at(-1)
  if (previous !== undefined && !hasAllowedDistance(candidate, previous)) return false

  const first = positions[0]
  if (first === undefined) return true

  if (positions.length === TARGET_POSITION_COUNT - 3 && distanceSquared(candidate, first) > (MAX_TARGET_DISTANCE * 2) ** 2) {
    return false
  }
  if (positions.length === TARGET_POSITION_COUNT - 2 && !hasAllowedDistance(candidate, first)) return false
  if (positions.length === TARGET_POSITION_COUNT - 1 && !hasAllowedDistance(candidate, first)) return false
  return true
}

function randomCandidate(random: () => number): Point2D {
  return {
    x: PLAYFIELD_MIN_X + random() * (PLAYFIELD_MAX_X - PLAYFIELD_MIN_X),
    y: PLAYFIELD_MIN_Y + random() * (PLAYFIELD_MAX_Y - PLAYFIELD_MIN_Y),
  }
}

function fallbackCandidate(positions: readonly Point2D[], random: () => number): Point2D | null {
  const candidates: Point2D[] = []
  for (let y = PLAYFIELD_MIN_Y; y <= PLAYFIELD_MAX_Y; y += FALLBACK_GRID_STEP) {
    for (let x = PLAYFIELD_MIN_X; x <= PLAYFIELD_MAX_X; x += FALLBACK_GRID_STEP) {
      const candidate = { x, y }
      if (isValidCandidate(candidate, positions)) candidates.push(candidate)
    }
  }
  if (candidates.length === 0) return null
  return candidates[Math.floor(random() * candidates.length)]!
}

export function createTargetPattern(seed = BUG_HUNTER_SEED): TargetPattern {
  const random = seededRandom(seed)
  const positions: Point2D[] = []

  while (positions.length < TARGET_POSITION_COUNT) {
    let candidate: Point2D | null = null
    for (let attempts = 0; attempts < MAX_ATTEMPTS_PER_POSITION; attempts += 1) {
      const sampled = randomCandidate(random)
      if (isValidCandidate(sampled, positions)) {
        candidate = sampled
        break
      }
    }
    candidate ??= fallbackCandidate(positions, random)
    if (candidate === null) {
      throw new Error('Could not generate a separated Bug Hunter target pattern.')
    }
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