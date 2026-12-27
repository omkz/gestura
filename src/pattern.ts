export interface DropSpec {
  atMs: number
  unitX: number
  fallMs: number
  kind?: DropKind
}

export type DropKind = 'normal' | 'golden' | 'bomb'

export interface DropPattern {
  cycleMs: number
  drops: readonly DropSpec[]
}

export interface ScheduledDrop {
  spawnAt: number
  unitX: number
  fallMs: number
  kind: DropKind
}

const ROUND_DROP_WINDOW_MS = 58_000
const RIM_CROSSING_PROGRESS = 400 / 444

export const ROUND_SEED = 0xE66_2026
export const SPECIAL_START_MS = 10_000
export const REACH_UNITS_PER_SECOND = 1
export const BOMB_CLEARANCE_UNITS = 0.14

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

function shuffle<T>(values: T[], random: () => number): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1))
    ;[values[index], values[swapIndex]] = [values[swapIndex]!, values[index]!]
  }
  return values
}

function dropKinds(count: number, drops: readonly DropSpec[], random: () => number): DropKind[] {
  const kinds: DropKind[] = Array.from({ length: count }, () => 'normal')
  const eligible = shuffle(
    drops.flatMap((drop, index) => drop.atMs >= SPECIAL_START_MS ? [index] : []),
    random,
  )
  const goldenCount = Math.min(eligible.length, Math.round(count * 0.1))
  const bombCount = Math.min(eligible.length - goldenCount, Math.round(count * 0.1))
  const specialKinds = shuffle([
    ...Array.from({ length: goldenCount }, () => 'golden' as const),
    ...Array.from({ length: bombCount }, () => 'bomb' as const),
  ], random)

  specialKinds.forEach((kind, index) => {
    kinds[eligible[index]!] = kind
  })
  return kinds
}

function crossingAt(drop: DropSpec): number {
  return drop.atMs + drop.fallMs * RIM_CROSSING_PROGRESS
}

function safeBombPositions(drops: DropSpec[], random: () => number): void {
  const catchableIndices = drops.flatMap((drop, index) => drop.kind === 'bomb' ? [] : [index])
  let leftCount = drops.filter((drop) => drop.kind !== 'bomb' && drop.unitX < 0.5).length
  let rightCount = drops.filter((drop) => drop.kind !== 'bomb' && drop.unitX >= 0.5).length

  drops.forEach((drop, index) => {
    if (drop.kind !== 'bomb') return

    const previousIndex = catchableIndices.filter((catchableIndex) => catchableIndex < index).at(-1)
    const nextIndex = catchableIndices.find((catchableIndex) => catchableIndex > index)
    const previous = previousIndex === undefined ? { atMs: 0, unitX: 0.5, fallMs: 0 } : drops[previousIndex]!
    const next = nextIndex === undefined ? previous : drops[nextIndex]!
    const previousAt = previousIndex === undefined ? 0 : crossingAt(previous)
    const nextAt = nextIndex === undefined ? previousAt : crossingAt(next)
    const at = crossingAt(drop)
    const progress = nextAt > previousAt ? Math.min(1, Math.max(0, (at - previousAt) / (nextAt - previousAt))) : 0
    const pathX = previous.unitX + (next.unitX - previous.unitX) * progress
    const leftMax = Math.min(0.499, pathX - BOMB_CLEARANCE_UNITS)
    const rightMin = Math.max(0.501, pathX + BOMB_CLEARANCE_UNITS)
    const canPlaceLeft = leftMax >= 0
    const canPlaceRight = rightMin <= 1
    const placeLeft = canPlaceLeft && (!canPlaceRight || leftCount <= rightCount)

    if (placeLeft) {
      drop.unitX = random() * leftMax
      leftCount += 1
    } else {
      drop.unitX = rightMin + random() * (1 - rightMin)
      rightCount += 1
    }
  })
}

function buildRoundDrops(seed: number): DropSpec[] {
  const random = seededRandom(seed)
  const drops: DropSpec[] = []
  let atMs = 600
  while (atMs <= ROUND_DROP_WINDOW_MS) {
    const progress = atMs / ROUND_DROP_WINDOW_MS
    drops.push({
      atMs,
      unitX: 0,
      fallMs: Math.round(2_000 - 700 * progress),
    })
    atMs += Math.round(1_500 - 750 * progress)
  }

  const kinds = dropKinds(drops.length, drops, random)
  const sideHints = shuffle(Array.from({ length: drops.length }, (_, index) => index % 2 === 0 ? -1 : 1), random)
  drops.forEach((drop, index) => {
    const progress = drop.atMs / ROUND_DROP_WINDOW_MS
    const offset = 0.04 + progress * (0.1 + random() * 0.18)
    drop.unitX = Math.min(0.82, Math.max(0.18, 0.5 + sideHints[index]! * offset))
    drop.kind = kinds[index]!
  })

  let previousCatchableX = 0.5
  let previousCatchableAt = 0
  drops.forEach((drop) => {
    if (drop.kind === 'bomb') return
    const crossing = crossingAt(drop)
    const maximumMove = REACH_UNITS_PER_SECOND * Math.max(0, crossing - previousCatchableAt) / 1_000
    drop.unitX = Math.min(previousCatchableX + maximumMove, Math.max(previousCatchableX - maximumMove, drop.unitX))
    previousCatchableX = drop.unitX
    previousCatchableAt = crossing
  })
  safeBombPositions(drops, random)

  return drops
}

export function createRoundPattern(seed: number): DropPattern {
  return { cycleMs: 60_000, drops: buildRoundDrops(seed) }
}

export const DEFAULT_PATTERN: DropPattern = createRoundPattern(ROUND_SEED)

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
    kind: drop.kind ?? 'normal',
  }
}