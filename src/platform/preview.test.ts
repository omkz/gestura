import { describe, expect, it, vi } from 'vitest'
import {
  classifyHand,
  classifyFingertip,
  drawPreview,
  isPreviewToggleKey,
  palmPoint,
  PREVIEW_COLORS,
  previewSize,
  shouldDrawPreview,
} from './preview'

function makePreviewContext() {
  return {
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D
}

function makeLandmarks(): Float32Array {
  const landmarks = new Float32Array(42)
  for (let index = 0; index < 21; index += 1) {
    landmarks[index * 2] = index / 20
    landmarks[index * 2 + 1] = index / 40
  }
  return landmarks
}

describe('preview sizing and cadence', () => {
  it('caps preview width and preserves camera aspect ratio', () => {
    expect(previewSize(640, 480)).toEqual({ width: 200, height: 150 })
    expect(previewSize(160, 90)).toEqual({ width: 160, height: 90 })
    expect(previewSize(0, 480)).toBeNull()
    expect(previewSize(640, 0)).toBeNull()
  })

  it('allows at most 15 preview draws per second', () => {
    expect(shouldDrawPreview(66, 0)).toBe(false)
    expect(shouldDrawPreview(1_000 / 15, 0)).toBe(true)
    expect(shouldDrawPreview(200, 150)).toBe(false)
  })
})

describe('hand feedback', () => {
  it('averages palm landmarks and can write into a reused point', () => {
    const landmarks = makeLandmarks()
    const out = { x: 0, y: 0 }
    expect(palmPoint(landmarks, out)).toBe(out)
    expect(out.x).toBeCloseTo((0 + 5 / 20 + 9 / 20 + 13 / 20 + 17 / 20) / 5)
    expect(out.y).toBeCloseTo((0 + 5 / 40 + 9 / 40 + 13 / 40 + 17 / 40) / 5)
    expect(palmPoint(null)).toBeNull()
    expect(palmPoint(new Float32Array(10))).toBeNull()
  })

  it('classifies control range edges, outside hands, and stale samples', () => {
    expect(classifyHand(0.1, 0)).toBe('inside')
    expect(classifyHand(0.9, 0)).toBe('inside')
    expect(classifyHand(0.09, 0)).toBe('outside')
    expect(classifyHand(0.91, 0)).toBe('outside')
    expect(classifyHand(0.5, 249)).toBe('inside')
    expect(classifyHand(0.5, 250)).toBe('lost')
    expect(classifyHand(null, 0)).toBe('lost')
    expect(classifyHand(Number.NaN, 0)).toBe('lost')
  })

  it('classifies fingertip points against the central rectangle and tracking age', () => {
    expect(classifyFingertip({ x: 0.1, y: 0.9 }, 0)).toBe('inside')
    expect(classifyFingertip({ x: 0.09, y: 0.5 }, 0)).toBe('outside')
    expect(classifyFingertip({ x: 0.5, y: 0.91 }, 0)).toBe('outside')
    expect(classifyFingertip({ x: 0.5, y: 0.5 }, 249)).toBe('inside')
    expect(classifyFingertip({ x: 0.5, y: 0.5 }, 250)).toBe('lost')
    expect(classifyFingertip(null, 0)).toBe('lost')
    expect(classifyFingertip({ x: Number.NaN, y: 0.5 }, 0)).toBe('lost')
  })

  it('accepts V without modifiers or repeats as the preview toggle', () => {
    expect(isPreviewToggleKey({ key: 'v' })).toBe(true)
    expect(isPreviewToggleKey({ key: 'V' })).toBe(true)
    expect(isPreviewToggleKey({ key: 'v', ctrlKey: true })).toBe(false)
    expect(isPreviewToggleKey({ key: 'v', metaKey: true })).toBe(false)
    expect(isPreviewToggleKey({ key: 'v', altKey: true })).toBe(false)
    expect(isPreviewToggleKey({ key: 'v', repeat: true })).toBe(false)
    expect(isPreviewToggleKey({ key: 'd' })).toBe(false)
  })
})

describe('drawPreview', () => {
  it('mirrors the existing video, draws 10/90 percent boundaries, skeleton, and palm highlight', () => {
    const context = makePreviewContext()
    const video = {} as HTMLVideoElement

    drawPreview(context, video, makeLandmarks(), 'inside', 100, 50)

    expect(context.translate).toHaveBeenCalledWith(100, 0)
    expect(context.scale).toHaveBeenCalledWith(-1, 1)
    expect(context.drawImage).toHaveBeenCalledWith(video, 0, 0, 100, 50)
    expect(context.fillRect).toHaveBeenNthCalledWith(1, 0, 0, 10, 50)
    expect(context.fillRect).toHaveBeenNthCalledWith(2, 90, 0, expect.closeTo(10, 5), 50)
    expect(context.moveTo).toHaveBeenCalledWith(10, 0)
    expect(context.moveTo).toHaveBeenCalledWith(90, 0)
    expect(context.arc).toHaveBeenCalledOnce()
    expect(context.fillStyle).toBe(PREVIEW_COLORS.inside)
    expect(context.restore).toHaveBeenCalledOnce()
  })

  it('uses the lost color and omits the stale hand skeleton', () => {
    const context = makePreviewContext()

    drawPreview(context, {} as HTMLVideoElement, makeLandmarks(), 'lost', 100, 50)

    expect(context.moveTo).toHaveBeenCalledTimes(2)
    expect(context.arc).not.toHaveBeenCalled()
    expect(context.strokeStyle).toBe(PREVIEW_COLORS.lost)
  })

  it('shades outside the active rectangle and highlights the fingertip', () => {
    const context = makePreviewContext()
    const landmarks = makeLandmarks()

    drawPreview(context, {} as HTMLVideoElement, landmarks, 'inside', 100, 50, 'fingertip')

    expect(context.fillRect).toHaveBeenCalledTimes(4)
    expect(context.fillRect).toHaveBeenNthCalledWith(3, 10, 0, 80, 5)
    expect(context.fillRect).toHaveBeenNthCalledWith(4, 10, 45, 80, expect.closeTo(5))
    expect(context.strokeRect).toHaveBeenCalledWith(10, 5, 80, 40)
    expect(context.arc).toHaveBeenCalledOnce()
  })
})