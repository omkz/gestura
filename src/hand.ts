const PALM_LANDMARKS = [0, 5, 9, 13, 17] as const

export type HandLandmark = { x: number }

export interface HandTracker {
  detect(video: HTMLVideoElement, timestampMs: number): number | null
  close(): void
}

export function palmX(landmarks: readonly HandLandmark[]): number | null {
  let total = 0

  for (const index of PALM_LANDMARKS) {
    const x = landmarks[index]?.x
    if (!Number.isFinite(x)) return null
    total += x
  }

  return total / PALM_LANDMARKS.length
}

export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

export function mirrorToUnit(x: number): number {
  return clamp((0.8 - x) / 0.6)
}

export async function createHandTracker(): Promise<HandTracker> {
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm')
  const landmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: '/models/hand_landmarker.task' },
    runningMode: 'VIDEO',
    numHands: 1,
  })

  return {
    detect(video, timestampMs) {
      const result = landmarker.detectForVideo(video, timestampMs)
      const landmarks = result.landmarks[0]
      const x = landmarks ? palmX(landmarks) : null
      return x === null ? null : mirrorToUnit(x)
    },
    close() {
      landmarker.close()
    },
  }
}