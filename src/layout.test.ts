import { describe, expect, it } from 'vitest'
import { computeStageLayout, GAME_HEIGHT, GAME_WIDTH } from './layout'

function expectContainedAndClear(
  layout: ReturnType<typeof computeStageLayout>,
  viewportWidth: number,
  viewportHeight: number,
  dockWidth: number,
  dockHeight: number,
  margin = 12,
): void {
  expect(layout.x).toBeGreaterThanOrEqual(0)
  expect(layout.y).toBeGreaterThanOrEqual(0)
  expect(layout.x + layout.width).toBeLessThanOrEqual(viewportWidth)
  expect(layout.y + layout.height).toBeLessThanOrEqual(viewportHeight)
  expect(layout.width / layout.height).toBeCloseTo(GAME_WIDTH / GAME_HEIGHT)

  const stageRight = layout.x + layout.width
  const stageBottom = layout.y + layout.height
  const dockLeft = viewportWidth - dockWidth - margin
  const dockTop = viewportHeight - dockHeight - margin
  const intersects = layout.x < viewportWidth - margin && stageRight > dockLeft && layout.y < viewportHeight - margin && stageBottom > dockTop
  expect(intersects).toBe(false)
}

describe('responsive stage layout', () => {
  it.each([
    [1366, 768, 'side'],
    [1920, 1080, 'beside'],
    [2560, 1440, 'beside'],
    [3440, 1440, 'beside'],
  ] as const)('fits %i×%i without covering the dock', (width, height, expectedMode) => {
    const layout = computeStageLayout(width, height, 220, 260)

    expect(layout.mode).toBe(expectedMode)
    expectContainedAndClear(layout, width, height, 220, 260)
  })

  it('reserves vertical space for the dock on narrow or portrait viewports', () => {
    const layout = computeStageLayout(390, 844, 220, 260)

    expect(layout.mode).toBe('bottom')
    expectContainedAndClear(layout, 390, 844, 220, 260)
    expect(layout.y + layout.height).toBeLessThanOrEqual(844 - 260 - 24)
  })

  it('uses the available space when there is no dock and never returns negative dimensions', () => {
    const fullFit = computeStageLayout(1366, 768, 0, 0)
    expect(fullFit.mode).toBe('beside')
    expect(fullFit.height).toBe(744)
    expect(fullFit.width).toBe(992)

    const tiny = computeStageLayout(10, 8, 220, 260)
    expect(tiny.width).toBeGreaterThanOrEqual(0)
    expect(tiny.height).toBeGreaterThanOrEqual(0)
  })
})