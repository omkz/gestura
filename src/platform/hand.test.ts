import { beforeEach, describe, expect, it, vi } from 'vitest'

const visionMocks = vi.hoisted(() => ({
  forVisionTasks: vi.fn(),
  createFromOptions: vi.fn(),
}))

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: visionMocks.forVisionTasks },
  HandLandmarker: { createFromOptions: visionMocks.createFromOptions },
}))

import {
  createWorkerHandTracker,
  createMainThreadHandTracker,
  fingertipPoint,
  hasWebGL2,
  inferImageFrame,
  loadHandLandmarker,
  loadPreferredLandmarker,
  mirrorToUnit,
  packLandmarks,
  palmX,
  HAND_LANDMARK_COUNT,
  type HandLandmarkerLike,
  type HandWorkerPort,
  type HandWorkerRequest,
  type HandWorkerResponse,
} from './hand'

beforeEach(() => vi.clearAllMocks())

type MessageListener = (event: { data: HandWorkerResponse }) => void
type ErrorListener = (event: { message?: string }) => void

class FakeWorker {
  readonly posted: Array<{ message: HandWorkerRequest; transfer: Transferable[] | undefined }> = []
  terminated = 0
  postFailure: Error | null = null
  private readonly messageListeners: MessageListener[] = []
  private readonly errorListeners: ErrorListener[] = []

  addEventListener(type: 'message', listener: MessageListener): void
  addEventListener(type: 'error', listener: ErrorListener): void
  addEventListener(type: 'message' | 'error', listener: MessageListener | ErrorListener): void {
    if (type === 'message') this.messageListeners.push(listener as MessageListener)
    else this.errorListeners.push(listener as ErrorListener)
  }

  removeEventListener(type: 'message', listener: MessageListener): void
  removeEventListener(type: 'error', listener: ErrorListener): void
  removeEventListener(type: 'message' | 'error', listener: MessageListener | ErrorListener): void {
    const listeners = type === 'message' ? this.messageListeners : this.errorListeners
    const index = listeners.indexOf(listener as MessageListener & ErrorListener)
    if (index >= 0) listeners.splice(index, 1)
  }

  postMessage(message: HandWorkerRequest, transfer?: Transferable[]): void {
    if (this.postFailure !== null) throw this.postFailure
    this.posted.push({ message, transfer })
  }

  terminate(): void {
    this.terminated += 1
  }

  emit(data: HandWorkerResponse): void {
    for (const listener of this.messageListeners) listener({ data })
  }

  emitError(message = 'worker crashed'): void {
    for (const listener of this.errorListeners) listener({ message })
  }
}

function makeBitmap(): ImageBitmap & { closed: boolean } {
  return {
    closed: false,
    close() {
      this.closed = true
    },
  } as ImageBitmap & { closed: boolean }
}

async function initializedTracker(options: Parameters<typeof createWorkerHandTracker>[1] = {}) {
  const worker = new FakeWorker()
  const trackerPromise = createWorkerHandTracker(
    () => worker as unknown as HandWorkerPort,
    { captureFrame: async () => makeBitmap(), ...options },
  )
  worker.emit({ type: 'ready' })
  return { worker, tracker: await trackerPromise }
}

describe('palmX', () => {
  it('averages the wrist and four knuckle x coordinates', () => {
    const landmarks = Array.from({ length: 21 }, (_, x) => ({ x }))

    expect(palmX(landmarks)).toBe((0 + 5 + 9 + 13 + 17) / 5)
  })

  it('returns null when the required landmarks are missing or invalid', () => {
    expect(palmX([{ x: 0 }])).toBeNull()
    expect(palmX(Array.from({ length: 21 }, () => ({ x: Number.NaN })))).toBeNull()
  })
})

describe('fingertipPoint', () => {
  it('reads index fingertip landmark 8 into a reusable point', () => {
    const landmarks = new Float32Array(HAND_LANDMARK_COUNT * 2)
    landmarks[16] = 0.73
    landmarks[17] = 0.28
    const out = { x: 0, y: 0 }

    expect(fingertipPoint(landmarks, out)).toBe(out)
    expect(out).toEqual({ x: Math.fround(0.73), y: Math.fround(0.28) })
  })

  it('rejects missing, short, or non-finite fingertip coordinates', () => {
    expect(fingertipPoint(null)).toBeNull()
    expect(fingertipPoint(new Float32Array(17))).toBeNull()
    const landmarks = new Float32Array(42)
    landmarks[16] = Number.NaN
    expect(fingertipPoint(landmarks)).toBeNull()
    landmarks[16] = 0.5
    landmarks[17] = Number.POSITIVE_INFINITY
    expect(fingertipPoint(landmarks)).toBeNull()
  })
})

describe('packLandmarks', () => {
  it('packs all normalized x/y coordinates into a reusable buffer', () => {
    const landmarks = Array.from({ length: HAND_LANDMARK_COUNT }, (_, index) => ({ x: index / 21, y: index / 42 }))
    const buffer = new Float32Array(HAND_LANDMARK_COUNT * 2)

    expect(packLandmarks(landmarks, buffer)).toBe(buffer)
    expect(Array.from(buffer.slice(0, 6))).toEqual([0, 0, 1 / 21, 1 / 42, 2 / 21, 2 / 42].map(Math.fround))
    expect(packLandmarks(landmarks, buffer)).toBe(buffer)
  })

  it('rejects missing, short, or invalid landmark sets', () => {
    expect(packLandmarks(undefined)).toBeNull()
    expect(packLandmarks([{ x: 0.5, y: 0.5 }])).toBeNull()
    expect(packLandmarks(Array.from({ length: HAND_LANDMARK_COUNT }, () => ({ x: 0.5 })))).toBeNull()
    expect(packLandmarks(Array.from({ length: HAND_LANDMARK_COUNT }, (_, index) => ({
      x: index === 3 ? Number.NaN : 0.5,
      y: 0.5,
    })))).toBeNull()
  })
})

describe('mirrorToUnit', () => {
  it('mirrors the configured camera range to unit coordinates', () => {
    expect(mirrorToUnit(0.9)).toBe(0)
    expect(mirrorToUnit(0.5)).toBeCloseTo(0.5)
    expect(mirrorToUnit(0.3)).toBeCloseTo(0.75)
    expect(mirrorToUnit(0.1)).toBe(1)
  })

  it('clamps coordinates outside the configured range', () => {
    expect(mirrorToUnit(0.95)).toBe(0)
    expect(mirrorToUnit(0.05)).toBe(1)
  })
})

describe('loadHandLandmarker', () => {
  it('uses the supplied local module WASM asset URLs and requested delegate', async () => {
    const fileset = {
      wasmLoaderPath: '/assets/vision_wasm_module_internal-loader.js',
      wasmBinaryPath: '/assets/vision_wasm_module_internal-binary.wasm',
    }
    const landmarker = { detectForVideo: vi.fn(), close: vi.fn() }
    visionMocks.createFromOptions.mockResolvedValue(landmarker)

    await loadHandLandmarker(true, fileset, 'GPU')

    expect(visionMocks.forVisionTasks).not.toHaveBeenCalled()
    expect(visionMocks.createFromOptions).toHaveBeenCalledWith(fileset, {
      baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: 1,
    })
  })
})

describe('GPU availability and delegate fallback', () => {
  it('detects WebGL2 with an OffscreenCanvas probe and releases its context', () => {
    const loseContext = vi.fn()
    const context = {
      isContextLost: vi.fn(() => false),
      getExtension: vi.fn(() => ({ loseContext })),
    }
    const getContext = vi.fn(() => context)

    expect(hasWebGL2(() => ({ getContext }))).toBe(true)
    expect(getContext).toHaveBeenCalledWith('webgl2')
    expect(loseContext).toHaveBeenCalledOnce()
  })

  it('rejects missing, lost, or throwing WebGL2 probes', () => {
    expect(hasWebGL2(() => ({ getContext: () => null }))).toBe(false)
    expect(hasWebGL2(() => ({
      getContext: () => ({
        isContextLost: () => true,
        getExtension: () => null,
      }),
    }))).toBe(false)
    expect(hasWebGL2(() => { throw new Error('unavailable') })).toBe(false)
  })

  it('uses GPU when available and retries initialization with CPU after a GPU failure', async () => {
    const landmarker = { detectForVideo: vi.fn(), close: vi.fn() } as unknown as HandLandmarkerLike
    const gpuLoad = vi.fn().mockResolvedValue(landmarker)
    await expect(loadPreferredLandmarker(gpuLoad, true)).resolves.toEqual({ landmarker, delegate: 'GPU' })
    expect(gpuLoad).toHaveBeenCalledExactlyOnceWith('GPU')

    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const cpuLoad = vi.fn()
      .mockRejectedValueOnce(new Error('GPU unavailable'))
      .mockResolvedValueOnce(landmarker)
    await expect(loadPreferredLandmarker(cpuLoad, true)).resolves.toEqual({ landmarker, delegate: 'CPU' })
    expect(cpuLoad.mock.calls).toEqual([['GPU'], ['CPU']])
    expect(warning).toHaveBeenCalledOnce()
    warning.mockRestore()
  })

  it('uses only CPU when WebGL2 is unavailable and propagates CPU initialization failures', async () => {
    const landmarker = { detectForVideo: vi.fn(), close: vi.fn() } as unknown as HandLandmarkerLike
    const loadCpu = vi.fn().mockResolvedValue(landmarker)
    await expect(loadPreferredLandmarker(loadCpu, false)).resolves.toEqual({ landmarker, delegate: 'CPU' })
    expect(loadCpu).toHaveBeenCalledExactlyOnceWith('CPU')

    await expect(loadPreferredLandmarker(
      vi.fn().mockRejectedValue(new Error('CPU unavailable')),
      false,
    )).rejects.toThrow('CPU unavailable')
  })
})

describe('worker hand tracker', () => {
  it('initializes, transfers ImageBitmap frames, skips while busy and returns worker measurements once', async () => {
    const worker = new FakeWorker()
    const frame = makeBitmap()
    let captures = 0
    const trackerPromise = createWorkerHandTracker(
      () => worker as unknown as HandWorkerPort,
      {
        captureFrame: async () => {
          captures += 1
          return frame
        },
      },
    )
    expect(worker.posted[0].message).toEqual({ type: 'init' })
    worker.emit({ type: 'ready', delegate: 'GPU' })
    const tracker = await trackerPromise
    const video = {} as HTMLVideoElement

    expect(tracker.mode).toBe('worker')
    expect(tracker.delegate).toBe('GPU')
    expect(tracker.request(video, 123)).toBe(true)
    expect(tracker.busy).toBe(true)
    expect(tracker.request(video, 124)).toBe(false)
    expect(captures).toBe(1)
    await Promise.resolve()

    const request = worker.posted[1]
    expect(request.message).toMatchObject({ type: 'detect', id: 1, timestampMs: 123, frame })
    expect(request.transfer).toEqual([frame])
    expect(tracker.poll()).toBeNull()
    worker.emit({ type: 'result', id: 999, x: 0.4, durationMs: 2, landmarks: null })
    expect(tracker.poll()).toBeNull()
    expect(tracker.busy).toBe(true)

    const landmarks = new Float32Array(HAND_LANDMARK_COUNT * 2)
    worker.emit({ type: 'result', id: 1, x: 0.75, durationMs: 11.5, landmarks })
    expect(tracker.busy).toBe(false)
    expect(tracker.poll()).toEqual({ x: 0.75, durationMs: 11.5, landmarks })
    expect(tracker.poll()).toBeNull()
    tracker.close()
    expect(worker.terminated).toBe(1)
  })

  it('terminates on worker initialization errors, crashes and timeout', async () => {
    const initFailureWorker = new FakeWorker()
    const failedInitialization = createWorkerHandTracker(() => initFailureWorker as unknown as HandWorkerPort)
    initFailureWorker.emit({ type: 'init-error', message: 'missing local WASM' })
    await expect(failedInitialization).rejects.toThrow('missing local WASM')
    expect(initFailureWorker.terminated).toBe(1)

    const crashedWorker = new FakeWorker()
    const failedWorker = createWorkerHandTracker(() => crashedWorker as unknown as HandWorkerPort)
    crashedWorker.emitError()
    await expect(failedWorker).rejects.toThrow('worker crashed')
    expect(crashedWorker.terminated).toBe(1)

    vi.useFakeTimers()
    try {
      const timedOutWorker = new FakeWorker()
      const timedOut = createWorkerHandTracker(
        () => timedOutWorker as unknown as HandWorkerPort,
        { initTimeoutMs: 5 },
      )
      const rejection = expect(timedOut).rejects.toThrow('timed out')
      await vi.advanceTimersByTimeAsync(6)
      await rejection
      expect(timedOutWorker.terminated).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('closes a captured bitmap and ignores it when the session closes mid-capture', async () => {
    const worker = new FakeWorker()
    let resolveCapture!: (frame: ImageBitmap) => void
    const capture = new Promise<ImageBitmap>((resolve) => {
      resolveCapture = resolve
    })
    const trackerPromise = createWorkerHandTracker(
      () => worker as unknown as HandWorkerPort,
      { captureFrame: () => capture },
    )
    worker.emit({ type: 'ready' })
    const tracker = await trackerPromise
    expect(tracker.delegate).toBe('CPU')
    tracker.request({} as HTMLVideoElement, 1)
    tracker.close()

    const frame = makeBitmap()
    resolveCapture(frame)
    await Promise.resolve()
    expect(frame.closed).toBe(true)
    expect(worker.posted).toHaveLength(1)
    expect(tracker.poll()).toBeNull()
  })

  it('closes bitmaps when postMessage fails and surfaces worker inference failures', async () => {
    const frame = makeBitmap()
    const { worker, tracker } = await initializedTracker({ captureFrame: async () => frame })
    const video = {} as HTMLVideoElement
    tracker.request(video, 1)
    worker.postFailure = new Error('transfer failed')
    await Promise.resolve()
    expect(frame.closed).toBe(true)
    expect(() => tracker.poll()).toThrow('transfer failed')
    tracker.close()

    const { worker: failedWorker, tracker: failedTracker } = await initializedTracker()
    failedTracker.request(video, 2)
    await Promise.resolve()
    failedWorker.emit({ type: 'error', id: 1, message: 'inference failed' })
    expect(() => failedTracker.poll()).toThrow('inference failed')
    failedTracker.close()
  })

  it('ignores a result delivered after close and cancels worker initialization on abort', async () => {
    const { worker, tracker } = await initializedTracker()
    tracker.request({} as HTMLVideoElement, 1)
    await Promise.resolve()
    tracker.close()
    worker.emit({ type: 'result', id: 1, x: 0.5, durationMs: 4, landmarks: null })
    expect(tracker.poll()).toBeNull()

    const controller = new AbortController()
    const pendingWorker = new FakeWorker()
    const pending = createWorkerHandTracker(
      () => pendingWorker as unknown as HandWorkerPort,
      { signal: controller.signal },
    )
    controller.abort(new Error('camera restarted'))
    await expect(pending).rejects.toThrow('camera restarted')
    expect(pendingWorker.terminated).toBe(1)
  })
})

describe('worker image inference', () => {
  it('returns normalized coordinates and worker-measured duration while always closing the bitmap', () => {
    const frame = makeBitmap()
    const landmarks = Array.from({ length: HAND_LANDMARK_COUNT }, () => ({ x: 0.5, y: 0.25 }))
    const landmarker: HandLandmarkerLike = {
      detectForVideo: () => ({ landmarks: [landmarks] }),
      close() {},
    }
    const times = [100, 117]

    const result = inferImageFrame(landmarker, frame, 50, () => times.shift()!)
    expect(result.x).toBeCloseTo(0.5)
    expect(result.durationMs).toBe(17)
    expect(result.landmarks).toHaveLength(HAND_LANDMARK_COUNT * 2)
    expect(Array.from(result.landmarks!.slice(0, 4))).toEqual([0.5, 0.25, 0.5, 0.25])
    expect(frame.closed).toBe(true)
  })

  it('closes the bitmap when MediaPipe detection throws', () => {
    const frame = makeBitmap()
    const landmarker: HandLandmarkerLike = {
      detectForVideo: () => { throw new Error('detect failed') },
      close() {},
    }

    expect(() => inferImageFrame(landmarker, frame, 1)).toThrow('detect failed')
    expect(frame.closed).toBe(true)
  })
})

describe('main-thread hand tracker', () => {
  it('reuses one packed landmark buffer across inference results', async () => {
    const detection = vi.fn()
      .mockReturnValueOnce({ landmarks: [Array.from({ length: HAND_LANDMARK_COUNT }, () => ({ x: 0.4, y: 0.3 }))] })
      .mockReturnValueOnce({ landmarks: [Array.from({ length: HAND_LANDMARK_COUNT }, () => ({ x: 0.6, y: 0.7 }))] })
    const landmarker: HandLandmarkerLike = { detectForVideo: detection, close: vi.fn() }
    visionMocks.createFromOptions.mockResolvedValue(landmarker)
    const tracker = await createMainThreadHandTracker()

    tracker.request({} as HTMLVideoElement, 1)
    const first = tracker.poll()!
    const buffer = first.landmarks
    expect(buffer).not.toBeNull()

    tracker.request({} as HTMLVideoElement, 2)
    const second = tracker.poll()!
    expect(second.landmarks).toBe(buffer)
    expect(buffer![0]).toBeCloseTo(0.6)
    expect(buffer![1]).toBeCloseTo(0.7)
    tracker.close()
    expect(landmarker.close).toHaveBeenCalledOnce()
  })
})