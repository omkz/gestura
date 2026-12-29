import { describe, expect, it } from 'vitest'
import {
  createTargetPattern,
  DEFAULT_TARGET_PATTERN,
  practicePosition,
  targetPositionAt,
} from './pattern'
import { TARGET_RADIUS, WORLD_HEIGHT, WORLD_WIDTH } from './game'

describe('Bug Hunter target pattern', () => {
  it('creates a deterministic sequence and cycles through its positions', () => {
    const first = createTargetPattern(1234)
    const repeated = createTargetPattern(1234)

    expect(first).toEqual(repeated)
    expect(createTargetPattern(1235)).not.toEqual(first)
    expect(targetPositionAt(first, first.positions.length)).toEqual(first.positions[0])
    expect(DEFAULT_TARGET_PATTERN).toEqual(createTargetPattern())
  })

  it('keeps target circles inside the playfield, clear of the HUD, and separated', () => {
    const minimumDistance = TARGET_RADIUS * 2 + 24
    for (const seed of [1, 123, 4567, 0xabcdef]) {
      const { positions } = createTargetPattern(seed)
      for (let index = 0; index < positions.length; index += 1) {
        const point = positions[index]!
        expect(point.x).toBeGreaterThanOrEqual(TARGET_RADIUS)
        expect(point.x).toBeLessThanOrEqual(WORLD_WIDTH - TARGET_RADIUS)
        expect(point.y).toBeGreaterThanOrEqual(88)
        expect(point.y).toBeLessThanOrEqual(WORLD_HEIGHT - TARGET_RADIUS)
        const next = positions[(index + 1) % positions.length]!
        expect(Math.hypot(point.x - next.x, point.y - next.y)).toBeGreaterThanOrEqual(minimumDistance)
      }
    }
  })

  it('chooses a practice target away from the crosshair', () => {
    const cursor = { x: 320, y: 240 }
    const target = practicePosition(cursor)

    expect(Math.hypot(target.x - cursor.x, target.y - cursor.y)).toBeGreaterThan(TARGET_RADIUS * 2)
    expect(practicePosition(cursor)).toEqual(target)
  })
})