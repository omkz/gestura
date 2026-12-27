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

const ROUND_DROP_WINDOW_MS = 58_000
const OFFSET_SHAPE = [1, 0.55, 0.85, 0.35] as const

function buildRoundDrops(): DropSpec[] {
  const drops: DropSpec[] = []
  let atMs = 600
  let index = 0
  while (atMs <= ROUND_DROP_WINDOW_MS) {
    const progress = atMs / ROUND_DROP_WINDOW_MS
    const side = index % 2 === 0 ? 1 : -1
    const offset = (0.08 + 0.37 * progress) * OFFSET_SHAPE[index % OFFSET_SHAPE.length]!
    drops.push({
      atMs,
      unitX: Math.round((0.5 + side * offset) * 1_000) / 1_000,
      fallMs: Math.round(2_000 - 700 * progress),
    })
    atMs += Math.round(1_500 - 750 * progress)
    index += 1
  }
  return drops
}

export const DEFAULT_PATTERN: DropPattern = {
  cycleMs: 60_000,
  drops: buildRoundDrops(),
}

export interface PracticeSettings {
  firstDelayMs: number
  gapMs: number
  fallMs: number
  unitXs: readonly number[]
}

export const DEFAULT_PRACTICE: PracticeSettings = {
  firstDelayMs: 600,
  gapMs: 700,
  fallMs: 2_800,
  unitXs: [0.5, 0.4, 0.6],
}

export function practiceUnitX(settings: PracticeSettings, index: number): number {
  if (settings.unitXs.length === 0) throw new RangeError('Practice settings must contain at least one position.')
  return settings.unitXs[index % settings.unitXs.length]!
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