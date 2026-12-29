import { CONTROL_MAX_X, CONTROL_MIN_X, fingertipPoint, TRACKING_LOSS_MS } from './hand'

export const PREVIEW_MAX_WIDTH = 200
export const PREVIEW_MAX_FPS = 15
const PREVIEW_FRAME_INTERVAL_MS = 1_000 / PREVIEW_MAX_FPS
const PALM_LANDMARKS = [0, 5, 9, 13, 17] as const

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
] as const

export type PreviewState = 'inside' | 'outside' | 'lost'
export type PreviewControl = 'palm' | 'fingertip'

export const PREVIEW_COLORS: Readonly<Record<PreviewState, string>> = {
  inside: '#55d889',
  outside: '#f0ce58',
  lost: '#f06b6b',
}

export interface PreviewPoint {
  x: number
  y: number
}

export interface PreviewSize {
  width: number
  height: number
}

const CONTROL_BOUNDARIES = [CONTROL_MIN_X, CONTROL_MAX_X] as const

export function previewSize(videoWidth: number, videoHeight: number): PreviewSize | null {
  if (!Number.isFinite(videoWidth) || !Number.isFinite(videoHeight) || videoWidth <= 0 || videoHeight <= 0) {
    return null
  }

  const width = Math.min(videoWidth, PREVIEW_MAX_WIDTH)
  return { width, height: Math.round(width * videoHeight / videoWidth) }
}

export function shouldDrawPreview(nowMs: number, lastDrawAt: number): boolean {
  return nowMs - lastDrawAt >= PREVIEW_FRAME_INTERVAL_MS
}

export function palmPoint(landmarks: Float32Array | null, out: PreviewPoint = { x: 0, y: 0 }): PreviewPoint | null {
  if (landmarks === null || landmarks.length < 42) return null

  let x = 0
  let y = 0
  for (const index of PALM_LANDMARKS) {
    const landmarkX = landmarks[index * 2]
    const landmarkY = landmarks[index * 2 + 1]
    if (!Number.isFinite(landmarkX) || !Number.isFinite(landmarkY)) return null
    x += landmarkX
    y += landmarkY
  }

  out.x = x / PALM_LANDMARKS.length
  out.y = y / PALM_LANDMARKS.length
  return out
}

export function classifyHand(palmX: number | null, sampleAgeMs: number): PreviewState {
  if (palmX === null || !Number.isFinite(palmX) || sampleAgeMs >= TRACKING_LOSS_MS) return 'lost'
  return palmX >= CONTROL_MIN_X && palmX <= CONTROL_MAX_X ? 'inside' : 'outside'
}

export function classifyFingertip(point: PreviewPoint | null, sampleAgeMs: number): PreviewState {
  if (
    point === null ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    sampleAgeMs >= TRACKING_LOSS_MS
  ) return 'lost'
  return point.x >= CONTROL_MIN_X && point.x <= CONTROL_MAX_X &&
    point.y >= CONTROL_MIN_X && point.y <= CONTROL_MAX_X ? 'inside' : 'outside'
}

export interface PreviewToggleEvent {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  repeat?: boolean
}

export function isPreviewToggleKey(event: PreviewToggleEvent): boolean {
  return event.key.toLowerCase() === 'v' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat
}

export function drawPreview(
  context: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  landmarks: Float32Array | null,
  state: PreviewState,
  width: number,
  height: number,
  control: PreviewControl = 'palm',
): void {
  context.clearRect(0, 0, width, height)
  context.save()
  context.translate(width, 0)
  context.scale(-1, 1)
  context.drawImage(video, 0, 0, width, height)

  context.fillStyle = 'rgb(0 0 0 / 35%)'
  if (control === 'palm') {
    context.fillRect(0, 0, width * CONTROL_MIN_X, height)
    context.fillRect(width * CONTROL_MAX_X, 0, width * (1 - CONTROL_MAX_X), height)

    context.strokeStyle = PREVIEW_COLORS[state]
    context.lineWidth = 2
    for (const boundary of CONTROL_BOUNDARIES) {
      const x = width * boundary
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x, height)
      context.stroke()
    }
  } else {
    const activeWidth = width * (CONTROL_MAX_X - CONTROL_MIN_X)
    const activeHeight = height * (CONTROL_MAX_X - CONTROL_MIN_X)
    context.fillRect(0, 0, width * CONTROL_MIN_X, height)
    context.fillRect(width * CONTROL_MAX_X, 0, width * (1 - CONTROL_MAX_X), height)
    context.fillRect(width * CONTROL_MIN_X, 0, activeWidth, height * CONTROL_MIN_X)
    context.fillRect(width * CONTROL_MIN_X, height * CONTROL_MAX_X, activeWidth, height * (1 - CONTROL_MAX_X))
    context.strokeStyle = PREVIEW_COLORS[state]
    context.lineWidth = 2
    context.strokeRect(width * CONTROL_MIN_X, height * CONTROL_MIN_X, activeWidth, activeHeight)
  }

  if (state !== 'lost' && landmarks !== null && landmarks.length >= 42) {
    context.strokeStyle = 'rgba(230, 255, 241, 0.9)'
    context.lineWidth = Math.max(1, width / 100)
    context.beginPath()
    for (const [from, to] of HAND_CONNECTIONS) {
      const fromX = landmarks[from * 2] * width
      const fromY = landmarks[from * 2 + 1] * height
      const toX = landmarks[to * 2] * width
      const toY = landmarks[to * 2 + 1] * height
      if (!Number.isFinite(fromX) || !Number.isFinite(fromY) || !Number.isFinite(toX) || !Number.isFinite(toY)) continue
      context.moveTo(fromX, fromY)
      context.lineTo(toX, toY)
    }
    context.stroke()

    const point = control === 'palm'
      ? palmPoint(landmarks, previewPalmScratch)
      : fingertipPoint(landmarks, previewFingertipScratch)
    if (point !== null) {
      context.beginPath()
      context.arc(point.x * width, point.y * height, Math.max(5, width / 24), 0, Math.PI * 2)
      context.fillStyle = PREVIEW_COLORS[state]
      context.fill()
      context.strokeStyle = '#fff'
      context.lineWidth = 2
      context.stroke()
    }
  }

  context.restore()
}

const previewPalmScratch: PreviewPoint = { x: 0, y: 0 }
const previewFingertipScratch: PreviewPoint = { x: 0, y: 0 }