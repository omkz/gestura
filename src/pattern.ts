export interface DropSpec {
  atMs: number
  unitX: number
  fallMs: number
}

export interface DropPattern {
  cycleMs: number
  drops: readonly DropSpec[]
}

export interface ScheduledDrop {
  spawnAt: number
  unitX: number
  fallMs: number
}

export const DEFAULT_PATTERN: DropPattern = {
  cycleMs: 3_000,
  drops: [
    { atMs: 0, unitX: 0.52, fallMs: 1_800 },
    { atMs: 900, unitX: 0.34, fallMs: 1_600 },
    { atMs: 1_650, unitX: 0.72, fallMs: 1_400 },
    { atMs: 2_300, unitX: 0.18, fallMs: 1_250 },
  ],
}

export function dropAt(pattern: DropPattern, index: number): ScheduledDrop {
  if (pattern.drops.length === 0) throw new RangeError('A drop pattern must contain at least one drop.')
  if (!Number.isInteger(index) || index < 0) throw new RangeError('Drop index must be a non-negative integer.')

  const cycleIndex = Math.floor(index / pattern.drops.length)
  const drop = pattern.drops[index % pattern.drops.length]!
  return {
    spawnAt: cycleIndex * pattern.cycleMs + drop.atMs,
    unitX: drop.unitX,
    fallMs: drop.fallMs,
  }
}