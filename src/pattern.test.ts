import { describe, expect, it } from 'vitest'
import { BASKET_RIM_Y, BREAK_Y, EGG_SPAWN_Y } from './game'
import {
  BOMB_CLEARANCE_UNITS,
  DEFAULT_PATTERN,
  REACH_UNITS_PER_SECOND,
  ROUND_SEED,
  SPECIAL_START_MS,
  createRoundPattern,
  dropAt,
  type DropPattern,
  type DropSpec,
} from './pattern'

const crossingAt = (drop: DropSpec): number =>
  drop.atMs + drop.fallMs * (BASKET_RIM_Y - EGG_SPAWN_Y) / (BREAK_Y - EGG_SPAWN_Y)

describe('drop pattern', () => {
  it('repeats the same drop sequence with a cycle offset', () => {
    const pattern: DropPattern = {
      cycleMs: 1_000,
      drops: [
        { atMs: 100, unitX: 0.2, fallMs: 800 },
        { atMs: 600, unitX: 0.8, fallMs: 700 },
      ],
    }

    expect(dropAt(pattern, 0)).toEqual({ spawnAt: 100, unitX: 0.2, fallMs: 800, kind: 'normal' })
    expect(dropAt(pattern, 1)).toEqual({ spawnAt: 600, unitX: 0.8, fallMs: 700, kind: 'normal' })
    expect(dropAt(pattern, 2)).toEqual({ spawnAt: 1_100, unitX: 0.2, fallMs: 800, kind: 'normal' })
    expect(dropAt(pattern, 3)).toEqual({ spawnAt: 1_600, unitX: 0.8, fallMs: 700, kind: 'normal' })
  })

  it('repeats a seeded sequence and changes it for a different seed', () => {
    expect(createRoundPattern(1234)).toEqual(createRoundPattern(1234))
    expect(createRoundPattern(1234)).not.toEqual(createRoundPattern(1235))
    expect(DEFAULT_PATTERN).toEqual(createRoundPattern(ROUND_SEED))
  })

  it('balances sides without predictable alternation and keeps all positions in bounds', () => {
    for (const seed of [ROUND_SEED, 1, 123, 4567, 0xabcdef]) {
      const drops = createRoundPattern(seed).drops
      const left = drops.filter((drop) => drop.unitX < 0.5).length
      const right = drops.filter((drop) => drop.unitX > 0.5).length
      const sideChanges = drops.slice(1)
        .filter((drop, index) => (drop.unitX < 0.5) !== (drops[index]!.unitX < 0.5)).length

      expect(Math.abs(drops[0]!.unitX - 0.5)).toBeLessThan(0.1)
      expect(Math.abs(left - right)).toBeLessThanOrEqual(4)
      expect(sideChanges).toBeLessThan(drops.length - 1)
      expect(drops.every((drop) => drop.unitX >= 0 && drop.unitX <= 1)).toBe(true)
    }
  })

  it('introduces special objects after ten seconds at approximately the requested rates', () => {
    const patterns = Array.from({ length: 20 }, (_, index) => createRoundPattern(index + 1))
    const drops = patterns.flatMap((pattern) => pattern.drops)
    const counts = drops.reduce<Record<string, number>>((result, drop) => {
      const kind = drop.kind ?? 'normal'
      result[kind] = (result[kind] ?? 0) + 1
      return result
    }, {})

    expect(patterns.every((pattern) => pattern.drops
      .filter((drop) => drop.atMs < SPECIAL_START_MS)
      .every((drop) => drop.kind === 'normal'))).toBe(true)
    expect(counts.normal! / drops.length).toBeGreaterThanOrEqual(0.76)
    expect(counts.normal! / drops.length).toBeLessThanOrEqual(0.84)
    expect(counts.golden! / drops.length).toBeGreaterThanOrEqual(0.07)
    expect(counts.bomb! / drops.length).toBeGreaterThanOrEqual(0.07)
  })

  it('gradually widens catchable positions and shortens gaps and fall times', () => {
    const drops = DEFAULT_PATTERN.drops
    const gaps = drops.slice(1).map((drop, index) => drop.atMs - drops[index]!.atMs)
    const catchable = drops.filter((drop) => drop.kind !== 'bomb')
    const earlySpread = Math.max(...catchable.slice(0, 10).map((drop) => Math.abs(drop.unitX - 0.5)))
    const lateSpread = Math.max(...catchable.slice(-10).map((drop) => Math.abs(drop.unitX - 0.5)))

    expect(Math.abs(drops[0]!.unitX - 0.5)).toBeLessThan(0.1)
    expect(drops.at(-1)!.atMs).toBeLessThan(60_000)
    expect(gaps.every((gap, index) => gap > 0 && (index === 0 || gap <= gaps[index - 1]!))).toBe(true)
    expect(drops.at(-1)!.fallMs).toBeLessThan(drops[0]!.fallMs)
    expect(lateSpread).toBeGreaterThan(earlySpread)
  })

  it('keeps catchable drops within the time available to move between rim crossings', () => {
    for (const seed of [1, 123, ROUND_SEED, 0xabcdef]) {
      const catchable = createRoundPattern(seed).drops.filter((drop) => drop.kind !== 'bomb')
      for (let index = 1; index < catchable.length; index += 1) {
        const previous = catchable[index - 1]!
        const current = catchable[index]!
        const availableMove = REACH_UNITS_PER_SECOND * (crossingAt(current) - crossingAt(previous)) / 1_000
        expect(Math.abs(current.unitX - previous.unitX)).toBeLessThanOrEqual(availableMove + 1e-9)
      }
    }
  })

  it('places each bomb away from the straight path between neighboring catchable drops', () => {
    const drops = DEFAULT_PATTERN.drops
    const catchableIndices = drops.flatMap((drop, index) => drop.kind === 'bomb' ? [] : [index])
    for (const [index, bomb] of drops.entries()) {
      if (bomb.kind !== 'bomb') continue
      const previousIndex = catchableIndices.filter((catchableIndex) => catchableIndex < index).at(-1)
      const nextIndex = catchableIndices.find((catchableIndex) => catchableIndex > index)
      const previous = previousIndex === undefined ? { atMs: 0, unitX: 0.5, fallMs: 0 } : drops[previousIndex]!
      const next = nextIndex === undefined ? previous : drops[nextIndex]!
      const previousAt = previousIndex === undefined ? 0 : crossingAt(previous)
      const nextAt = nextIndex === undefined ? previousAt : crossingAt(next)
      const progress = nextAt > previousAt
        ? Math.min(1, Math.max(0, (crossingAt(bomb) - previousAt) / (nextAt - previousAt)))
        : 0
      const pathX = previous.unitX + (next.unitX - previous.unitX) * progress

      expect(Math.abs(bomb.unitX - pathX)).toBeGreaterThanOrEqual(BOMB_CLEARANCE_UNITS)
    }
  })
})