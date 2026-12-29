import type { Point2D } from './mini-game'
export { TRACKING_LOSS_MS } from './tracking'

const PALM_LANDMARKS = [0, 5, 9, 13, 17] as const

export const CONTROL_MIN_X = 0.1
export const CONTROL_MAX_X = 0.9
export const HAND_LANDMARK_COUNT = 21
export type HandLandmark = { x: number; y?: number }
export type HandDelegate = 'GPU' | 'CPU'

export interface HandLandmarkerLike {
  detectForVideo(frame: HTMLVideoElement | ImageBitmap, timestampMs: number): {
    landmarks: readonly (readonly HandLandmark[])[]
  }
  close(): void
}

export interface HandResult {
  x: number | null
  durationMs: number
  landmarks: Float32Array | null
}

export interface HandTracker {
  readonly mode: 'worker' | 'main'
  readonly delegate: HandDelegate
  readonly busy: boolean
  request(video: HTMLVideoElement, timestampMs: number): boolean
  poll(): HandResult | null
  close(): void
}

export type HandWorkerRequest =
  | { type: 'init' }
  | { type: 'detect'; id: number; frame: ImageBitmap; timestampMs: number }

export type HandWorkerResponse =
  | { type: 'ready'; delegate?: HandDelegate }
  | { type: 'init-error'; message: string }
  | { type: 'result'; id: number; x: number | null; durationMs: number; landmarks: Float32Array | null }
  | { type: 'error'; id: number; message: string }

export interface HandWorkerPort {
  addEventListener(type: 'message', listener: (event: { data: HandWorkerResponse }) => void): void
  addEventListener(type: 'error', listener: (event: { message?: string }) => void): void
  removeEventListener(type: 'message', listener: (event: { data: HandWorkerResponse }) => void): void
  removeEventListener(type: 'error', listener: (event: { message?: string }) => void): void
  postMessage(message: HandWorkerRequest, transfer?: Transferable[]): void
  terminate(): void
}

export interface WorkerTrackerOptions {
  captureFrame?: (video: HTMLVideoElement) => Promise<ImageBitmap>
  initTimeoutMs?: number
  signal?: AbortSignal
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
  return clamp((CONTROL_MAX_X - x) / (CONTROL_MAX_X - CONTROL_MIN_X))
}

export function unitFromLandmarks(landmarks: readonly HandLandmark[] | undefined): number | null {
  const x = landmarks ? palmX(landmarks) : null
  return x === null ? null : mirrorToUnit(x)
}

export function packLandmarks(
  landmarks: readonly HandLandmark[] | undefined,
  out: Float32Array = new Float32Array(HAND_LANDMARK_COUNT * 2),
): Float32Array | null {
  if (!landmarks || landmarks.length < HAND_LANDMARK_COUNT || out.length < HAND_LANDMARK_COUNT * 2) return null

  for (let index = 0; index < HAND_LANDMARK_COUNT; index += 1) {
    const landmark = landmarks[index]
    if (!Number.isFinite(landmark.x) || landmark.y === undefined || !Number.isFinite(landmark.y)) return null
    out[index * 2] = landmark.x
    out[index * 2 + 1] = landmark.y
  }

  return out
}

export function fingertipPoint(
  landmarks: Float32Array | null,
  out: Point2D = { x: 0, y: 0 },
): Point2D | null {
  if (landmarks === null || landmarks.length < 18) return null
  const x = landmarks[16]
  const y = landmarks[17]
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  out.x = x
  out.y = y
  return out
}

export async function loadHandLandmarker(
  useModule: boolean,
  wasmFileset?: { wasmLoaderPath: string; wasmBinaryPath: string },
  delegate: HandDelegate = 'CPU',
): Promise<HandLandmarkerLike> {
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const vision = wasmFileset ?? await FilesetResolver.forVisionTasks('/mediapipe/wasm', useModule)
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
    runningMode: 'VIDEO',
    numHands: 1,
  })
}

interface WebGL2ProbeContext {
  isContextLost(): boolean
  getExtension(name: 'WEBGL_lose_context'): { loseContext(): void } | null
}

interface WebGL2ProbeCanvas {
  getContext(contextId: 'webgl2'): WebGL2ProbeContext | null
}

export function hasWebGL2(createCanvas?: () => WebGL2ProbeCanvas): boolean {
  if (!createCanvas && typeof OffscreenCanvas === 'undefined') return false

  let context: WebGL2ProbeContext | null = null
  try {
    const canvas = createCanvas ? createCanvas() : new OffscreenCanvas(1, 1)
    context = canvas.getContext('webgl2')
    return context !== null && !context.isContextLost()
  } catch {
    return false
  } finally {
    try {
      context?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {
      // Releasing the probe context is best-effort; it must not block CPU fallback.
    }
  }
}

export interface PreferredHandLandmarker {
  landmarker: HandLandmarkerLike
  delegate: HandDelegate
}

export async function loadPreferredLandmarker(
  load: (delegate: HandDelegate) => Promise<HandLandmarkerLike>,
  webgl2Available: boolean,
): Promise<PreferredHandLandmarker> {
  if (webgl2Available) {
    try {
      return { landmarker: await load('GPU'), delegate: 'GPU' }
    } catch (error) {
      console.warn('MediaPipe GPU initialization failed; falling back to CPU.', error)
    }
  }

  return { landmarker: await load('CPU'), delegate: 'CPU' }
}

export function inferImageFrame(
  landmarker: HandLandmarkerLike,
  frame: ImageBitmap,
  timestampMs: number,
  now: () => number = () => performance.now(),
): HandResult {
  const startedAt = now()
  try {
    const result = landmarker.detectForVideo(frame, timestampMs)
    const landmarks = result.landmarks[0]
    return {
      x: unitFromLandmarks(landmarks),
      durationMs: now() - startedAt,
      landmarks: packLandmarks(landmarks),
    }
  } finally {
    frame.close()
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

export function createWorkerHandTracker(
  spawn: () => HandWorkerPort,
  options: WorkerTrackerOptions = {},
): Promise<HandTracker> {
  const signal = options.signal
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error('Hand tracking worker initialization was cancelled.'))

  let worker: HandWorkerPort
  try {
    worker = spawn()
  } catch (error) {
    return Promise.reject(error)
  }

  return new Promise((resolve, reject) => {
    let initialized = false
    let closed = false
    let busy = false
    let delegate: HandDelegate = 'CPU'
    let nextId = 0
    let pendingId: number | null = null
    let fatalError: Error | null = null
    let resultReady = false
    let initTimeout: ReturnType<typeof setTimeout> | null = null
    const result: HandResult = { x: null, durationMs: 0, landmarks: null }

    const clearInitTimeout = (): void => {
      if (initTimeout !== null) clearTimeout(initTimeout)
      initTimeout = null
    }

    const removeListeners = (): void => {
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onWorkerError)
      signal?.removeEventListener('abort', onAbort)
    }

    const terminate = (): void => {
      if (closed) return
      closed = true
      busy = false
      pendingId = null
      resultReady = false
      clearInitTimeout()
      removeListeners()
      worker.terminate()
    }

    const failInitialization = (error: unknown): void => {
      if (initialized || closed) return
      const failure = toError(error)
      closed = true
      clearInitTimeout()
      removeListeners()
      worker.terminate()
      reject(failure)
    }

    const tracker: HandTracker = {
      mode: 'worker',
      get delegate() {
        return delegate
      },
      get busy() {
        return busy
      },
      request(video, timestampMs): boolean {
        if (closed || busy || fatalError !== null) return false
        busy = true
        const id = ++nextId
        pendingId = id

        const captureFrame = options.captureFrame ?? ((source: HTMLVideoElement) => createImageBitmap(source))
        void captureFrame(video).then((frame) => {
          if (closed || pendingId !== id) {
            frame.close()
            return
          }
          try {
            worker.postMessage({ type: 'detect', id, frame, timestampMs }, [frame])
          } catch (error) {
            frame.close()
            if (pendingId === id) {
              pendingId = null
              busy = false
              fatalError = toError(error)
            }
          }
        }, (error: unknown) => {
          if (closed || pendingId !== id) return
          pendingId = null
          busy = false
          fatalError = toError(error)
        })
        return true
      },
      poll(): HandResult | null {
        if (closed) return null
        if (fatalError !== null) throw fatalError
        if (!resultReady) return null
        resultReady = false
        return result
      },
      close: terminate,
    }

    function onMessage(event: { data: HandWorkerResponse }): void {
      if (closed) return
      const message = event.data
      if (!initialized) {
        if (message.type === 'ready') {
          delegate = message.delegate ?? 'CPU'
          initialized = true
          clearInitTimeout()
          resolve(tracker)
        } else if (message.type === 'init-error') {
          failInitialization(message.message)
        }
        return
      }

      if (message.type === 'error' && message.id === pendingId) {
        pendingId = null
        busy = false
        fatalError = new Error(message.message)
      } else if (message.type === 'result' && message.id === pendingId) {
        pendingId = null
        busy = false
        result.x = message.x
        result.durationMs = message.durationMs
        result.landmarks = message.landmarks
        resultReady = true
      }
    }

    function onWorkerError(event: { message?: string }): void {
      const error = new Error(event.message || 'Hand tracking worker failed.')
      if (!initialized) {
        failInitialization(error)
      } else if (!closed) {
        pendingId = null
        busy = false
        fatalError = error
      }
    }

    function onAbort(): void {
      if (!initialized) {
        failInitialization(signal?.reason ?? new Error('Hand tracking worker initialization was cancelled.'))
      } else {
        terminate()
      }
    }

    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onWorkerError)
    signal?.addEventListener('abort', onAbort, { once: true })
    initTimeout = setTimeout(() => failInitialization(new Error('Hand tracking worker initialization timed out.')), options.initTimeoutMs ?? 20_000)

    try {
      worker.postMessage({ type: 'init' })
    } catch (error) {
      failInitialization(error)
    }
  })
}

export async function createMainThreadHandTracker(signal?: AbortSignal): Promise<HandTracker> {
  const landmarker = await loadHandLandmarker(false)
  if (signal?.aborted) {
    landmarker.close()
    throw signal.reason ?? new Error('Hand tracking initialization was cancelled.')
  }

  let closed = false
  let resultReady = false
  const result: HandResult = { x: null, durationMs: 0, landmarks: null }
  const landmarkBuffer = new Float32Array(HAND_LANDMARK_COUNT * 2)
  const close = (): void => {
    if (closed) return
    closed = true
    signal?.removeEventListener('abort', close)
    landmarker.close()
  }
  signal?.addEventListener('abort', close, { once: true })

  return {
    mode: 'main',
    delegate: 'CPU',
    get busy() {
      return false
    },
    request(video, timestampMs): boolean {
      if (closed) return false
      const startedAt = performance.now()
      const detection = landmarker.detectForVideo(video, timestampMs)
      const landmarks = detection.landmarks[0]
      result.x = unitFromLandmarks(landmarks)
      result.durationMs = performance.now() - startedAt
      result.landmarks = packLandmarks(landmarks, landmarkBuffer)
      resultReady = true
      return true
    },
    poll(): HandResult | null {
      if (closed || !resultReady) return null
      resultReady = false
      return result
    },
    close,
  }
}

export async function createHandTracker(spawn: () => HandWorkerPort, signal?: AbortSignal): Promise<HandTracker> {
  try {
    return await createWorkerHandTracker(spawn, { signal })
  } catch (workerError) {
    if (signal?.aborted) throw signal.reason ?? workerError
    console.warn('Hand tracking worker initialization failed; using main-thread inference.', workerError)
    return createMainThreadHandTracker(signal)
  }
}