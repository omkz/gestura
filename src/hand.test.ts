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
  inferImageFrame,
  loadHandLandmarker,
  mirrorToUnit,
  palmX,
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

describe('mirrorToUnit', () => {
  it('mirrors the configured camera range to unit coordinates', () => {
    expect(mirrorToUnit(0.8)).toBe(0)
    expect(mirrorToUnit(0.5)).toBeCloseTo(0.5)
    expect(mirrorToUnit(0.2)).toBe(1)
  })

  it('clamps coordinates outside the configured range', () => {
    expect(mirrorToUnit(1)).toBe(0)
    expect(mirrorToUnit(0)).toBe(1)
  })
})

describe('loadHandLandmarker', () => {
  it('uses the supplied local module WASM asset URLs', async () => {
    const fileset = {
      wasmLoaderPath: '/assets/vision_wasm_module_internal-loader.js',
      wasmBinaryPath: '/assets/vision_wasm_module_internal-binary.wasm',
    }
    const landmarker = { detectForVideo: vi.fn(), close: vi.fn() }
    visionMocks.createFromOptions.mockResolvedValue(landmarker)

    await loadHandLandmarker(true, fileset)

    expect(visionMocks.forVisionTasks).not.toHaveBeenCalled()
    expect(visionMocks.createFromOptions).toHaveBeenCalledWith(fileset, {
      baseOptions: { modelAssetPath: '/models/hand_landmarker.task' },
      runningMode: 'VIDEO',
      numHands: 1,
    })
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
    worker.emit({ type: 'ready' })
    const tracker = await trackerPromise
    const video = {} as HTMLVideoElement

    expect(tracker.mode).toBe('worker')
    expect(tracker.request(video, 123)).toBe(true)
    expect(tracker.busy).toBe(true)
    expect(tracker.request(video, 124)).toBe(false)
    expect(captures).toBe(1)
    await Promise.resolve()

    const request = worker.posted[1]
    expect(request.message).toMatchObject({ type: 'detect', id: 1, timestampMs: 123, frame })
    expect(request.transfer).toEqual([frame])
    expect(tracker.poll()).toBeNull()
    worker.emit({ type: 'result', id: 999, x: 0.4, durationMs: 2 })
    expect(tracker.poll()).toBeNull()
    expect(tracker.busy).toBe(true)

    worker.emit({ type: 'result', id: 1, x: 0.75, durationMs: 11.5 })
    expect(tracker.busy).toBe(false)
    expect(tracker.poll()).toEqual({ x: 0.75, durationMs: 11.5 })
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
    worker.emit({ type: 'result', id: 1, x: 0.5, durationMs: 4 })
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
    const landmarks = Array.from({ length: 21 }, () => ({ x: 0.5 }))
    const landmarker: HandLandmarkerLike = {
      detectForVideo: () => ({ landmarks: [landmarks] }),
      close() {},
    }
    const times = [100, 117]

    const result = inferImageFrame(landmarker, frame, 50, () => times.shift()!)
    expect(result.x).toBeCloseTo(0.5)
    expect(result.durationMs).toBe(17)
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