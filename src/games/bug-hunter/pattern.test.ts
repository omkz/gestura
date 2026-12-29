import { describe, expect, it } from 'vitest'
import {
  BUG_HUNTER_SEED,
  createTargetPattern,
  DEFAULT_TARGET_PATTERN,
  MAX_TARGET_DISTANCE,
  MIN_TARGET_DISTANCE,
  practicePosition,
  targetPositionAt,
  TARGET_POSITION_COUNT,
} from './pattern'
import { TARGET_RADIUS, WORLD_HEIGHT, WORLD_WIDTH } from './game'

describe('Bug Hunter target pattern', () => {
  it('creates a deterministic sequence and cycles through its positions', () => {
    const first = createTargetPattern(1234)
    const repeated = createTargetPattern(1234)

    expect(first).toEqual(repeated)
    expect(createTargetPattern(1235)).not.toEqual(first)
    expect(first.positions).toHaveLength(TARGET_POSITION_COUNT)
    expect(targetPositionAt(first, first.positions.length)).toEqual(first.positions[0])
    expect(DEFAULT_TARGET_PATTERN).toEqual(createTargetPattern(BUG_HUNTER_SEED))
  })

  it('keeps all consecutive target distances within range, including pattern wraparound', () => {
    for (let seed = 0; seed < 32; seed += 1) {
      const { positions } = createTargetPattern(seed)
      expect(positions).toHaveLength(TARGET_POSITION_COUNT)
      for (let index = 0; index < positions.length; index += 1) {
        const point = positions[index]!
        expect(point.x).toBeGreaterThanOrEqual(TARGET_RADIUS)
        expect(point.x).toBeLessThanOrEqual(WORLD_WIDTH - TARGET_RADIUS)
        expect(point.y).toBeGreaterThanOrEqual(88)
        expect(point.y).toBeLessThanOrEqual(WORLD_HEIGHT - TARGET_RADIUS)
        const next = positions[(index + 1) % positions.length]!
        const distance = Math.hypot(point.x - next.x, point.y - next.y)
        expect(distance).toBeGreaterThanOrEqual(MIN_TARGET_DISTANCE)
        expect(distance).toBeLessThanOrEqual(MAX_TARGET_DISTANCE)
      }
      expect(createTargetPattern(seed)).toEqual({ positions })
    }
  })

  it('chooses a practice target away from the crosshair', () => {
    const cursor = { x: 320, y: 240 }
    const target = practicePosition(cursor)

    expect(Math.hypot(target.x - cursor.x, target.y - cursor.y)).toBeGreaterThan(TARGET_RADIUS * 2)
    expect(practicePosition(cursor)).toEqual(target)
  })
})