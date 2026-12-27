import { describe, expect, it } from 'vitest'
import { DEFAULT_PATTERN, dropAt, type DropPattern } from './pattern'

describe('drop pattern', () => {
  it('repeats the same drop sequence with a cycle offset', () => {
    const pattern: DropPattern = {
      cycleMs: 1_000,
      drops: [
        { atMs: 100, unitX: 0.2, fallMs: 800 },
        { atMs: 600, unitX: 0.8, fallMs: 700 },
      ],
    }

    expect(dropAt(pattern, 0)).toEqual({ spawnAt: 100, unitX: 0.2, fallMs: 800 })
    expect(dropAt(pattern, 1)).toEqual({ spawnAt: 600, unitX: 0.8, fallMs: 700 })
    expect(dropAt(pattern, 2)).toEqual({ spawnAt: 1_100, unitX: 0.2, fallMs: 800 })
    expect(dropAt(pattern, 3)).toEqual({ spawnAt: 1_600, unitX: 0.8, fallMs: 700 })
  })

  it('keeps every default drop position within the normalized playfield', () => {
    expect(DEFAULT_PATTERN.drops.length).toBeGreaterThan(0)
    for (const drop of DEFAULT_PATTERN.drops) {
      expect(drop.unitX).toBeGreaterThanOrEqual(0)
      expect(drop.unitX).toBeLessThanOrEqual(1)
    }
  })

  it('starts near center, widens moves and shortens gaps within one round', () => {
    const drops = DEFAULT_PATTERN.drops
    const gaps = drops.slice(1).map((drop, index) => drop.atMs - drops[index]!.atMs)
    const moves = drops.slice(1).map((drop, index) => Math.abs(drop.unitX - drops[index]!.unitX))

    expect(Math.abs(drops[0]!.unitX - 0.5)).toBeLessThan(0.1)
    expect(drops.at(-1)!.atMs).toBeLessThan(60_000)
    expect(gaps.every((gap, index) => gap > 0 && (index === 0 || gap <= gaps[index - 1]!))).toBe(true)
    expect(moves.at(-1)!).toBeGreaterThan(moves[0]!)
    expect(gaps.at(-1)!).toBeLessThan(gaps[0]!)
  })
})