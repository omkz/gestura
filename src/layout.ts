export const GAME_WIDTH = 640
export const GAME_HEIGHT = 480

export type StageLayoutMode = 'beside' | 'side' | 'bottom'

export interface StageLayout {
  x: number
  y: number
  width: number
  height: number
  mode: StageLayoutMode
}

interface FitResult {
  width: number
  height: number
  scale: number
}

function nonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0
}

function fitStage(maxWidth: number, maxHeight: number): FitResult {
  const width = nonNegative(maxWidth)
  const height = nonNegative(maxHeight)
  const scale = Math.min(width / GAME_WIDTH, height / GAME_HEIGHT)
  return { width: GAME_WIDTH * scale, height: GAME_HEIGHT * scale, scale }
}

export function computeStageLayout(
  viewportWidth: number,
  viewportHeight: number,
  dockWidth: number,
  dockHeight: number,
  margin = 12,
  cornerWidth = 0,
  cornerHeight = 0,
): StageLayout {
  const width = nonNegative(viewportWidth)
  const height = nonNegative(viewportHeight)
  const safeMargin = nonNegative(margin)
  const controlsWidth = nonNegative(dockWidth)
  const controlsHeight = nonNegative(dockHeight)
  const topCornerWidth = nonNegative(cornerWidth)
  const topCornerHeight = nonNegative(cornerHeight)
  const reservedWidth = Math.max(controlsWidth, topCornerWidth)
  const beside = fitStage(width - 2 * safeMargin, height - 2 * safeMargin)

  if ((width - beside.width) / 2 >= reservedWidth + 2 * safeMargin) {
    return {
      x: (width - beside.width) / 2,
      y: (height - beside.height) / 2,
      width: beside.width,
      height: beside.height,
      mode: 'beside',
    }
  }

  const side = fitStage(width - 2 * (reservedWidth + 2 * safeMargin), height - 2 * safeMargin)
  const topSafeHeight = topCornerHeight > 0 ? topCornerHeight + 2 * safeMargin : safeMargin
  const bottomMaxHeight = height - topSafeHeight - 2 * safeMargin - controlsHeight
  const bottom = fitStage(width - 2 * safeMargin, bottomMaxHeight)

  if (side.scale >= bottom.scale) {
    return {
      x: (width - side.width) / 2,
      y: (height - side.height) / 2,
      width: side.width,
      height: side.height,
      mode: 'side',
    }
  }

  const bottomAvailableHeight = nonNegative(bottomMaxHeight)
  return {
    x: (width - bottom.width) / 2,
    y: Math.min(height, topSafeHeight) + (bottomAvailableHeight - bottom.height) / 2,
    width: bottom.width,
    height: bottom.height,
    mode: 'bottom',
  }
}