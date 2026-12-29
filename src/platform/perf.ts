import { TRACKING_LOSS_MS } from './tracking'

export interface RollingSamples {
  readonly count: number
  push(value: number): void
  clear(): void
  mean(): number
  percentile(p: number): number
}

export interface PerfCounts {
  objects: number
  objectLabel: string
  effects: number
  audioVoices: number
  heapUsedBytes: number | null
  inferenceMode: string | null
  inferenceDelegate: string | null
}

export interface PerfSnapshot extends PerfCounts {
  renderFps: number
  trackingFps: number
  inferenceFps: number
  validTrackingFps: number
  detectionRate: number
  trackingLossCount: number
  longestTrackingLossMs: number
  inputLatencyAverageMs: number
  inputLatencyP95Ms: number
  inferenceAverageMs: number
  inferenceP95Ms: number
  frameAverageMs: number
  frameP95Ms: number
}

export interface PerfMonitorOptions {
  intervalMs?: number
  frameCapacity?: number
  inferenceCapacity?: number
}

export interface PerfMonitor {
  reset(nowMs: number): void
  recordFrame(nowMs: number): void
  recordInference(durationMs: number): void
  recordRequest(nowMs: number): void
  recordHandResult(nowMs: number, hasHand: boolean): void
  report(nowMs: number, counts: PerfCounts): PerfSnapshot | null
}

export interface TimedSamples {
  readonly count: number
  readonly flagCount: number
  push(timeMs: number, value: number, flag: boolean): void
  pruneBefore(timeMs: number): void
  clear(): void
  mean(): number
  percentile(p: number): number
  max(): number
}

export interface DebugKeyEvent {
  key: string
  repeat?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
}

export function createRollingSamples(capacity: number): RollingSamples {
  const size = Math.max(1, Math.floor(capacity))
  const samples = new Float64Array(size)
  const sorted = new Float64Array(size)
  let writeIndex = 0
  let sampleCount = 0

  const copyToScratch = (): void => {
    const oldestIndex = (writeIndex - sampleCount + size) % size
    for (let index = 0; index < sampleCount; index += 1) {
      sorted[index] = samples[(oldestIndex + index) % size]
    }
    sorted.fill(Number.POSITIVE_INFINITY, sampleCount)
    sorted.sort()
  }

  return {
    get count(): number {
      return sampleCount
    },
    push(value: number): void {
      if (!Number.isFinite(value)) return
      samples[writeIndex] = value
      writeIndex = (writeIndex + 1) % size
      sampleCount = Math.min(sampleCount + 1, size)
    },
    clear(): void {
      writeIndex = 0
      sampleCount = 0
    },
    mean(): number {
      if (sampleCount === 0) return Number.NaN
      const oldestIndex = (writeIndex - sampleCount + size) % size
      let total = 0
      for (let index = 0; index < sampleCount; index += 1) {
        total += samples[(oldestIndex + index) % size]
      }
      return total / sampleCount
    },
    percentile(p: number): number {
      if (sampleCount === 0) return Number.NaN
      copyToScratch()
      const rank = Math.max(1, Math.ceil(Math.min(1, Math.max(0, p)) * sampleCount))
      return sorted[rank - 1]
    },
  }
}

export function createTimedSamples(capacity: number): TimedSamples {
  const size = Math.max(1, Math.floor(capacity))
  const times = new Float64Array(size)
  const values = new Float64Array(size)
  const flags = new Uint8Array(size)
  const sorted = new Float64Array(size)
  let firstIndex = 0
  let sampleCount = 0
  let flaggedCount = 0
  let valueCount = 0

  const removeFirst = (): void => {
    if (flags[firstIndex] !== 0) flaggedCount -= 1
    if (Number.isFinite(values[firstIndex])) valueCount -= 1
    firstIndex = (firstIndex + 1) % size
    sampleCount -= 1
  }

  return {
    get count(): number {
      return sampleCount
    },
    get flagCount(): number {
      return flaggedCount
    },
    push(timeMs: number, value: number, flag: boolean): void {
      if (!Number.isFinite(timeMs)) return
      if (sampleCount === size) removeFirst()
      const index = (firstIndex + sampleCount) % size
      times[index] = timeMs
      values[index] = value
      flags[index] = flag ? 1 : 0
      sampleCount += 1
      if (flag) flaggedCount += 1
      if (Number.isFinite(value)) valueCount += 1
    },
    pruneBefore(timeMs: number): void {
      while (sampleCount > 0 && times[firstIndex] < timeMs) removeFirst()
    },
    clear(): void {
      firstIndex = 0
      sampleCount = 0
      flaggedCount = 0
      valueCount = 0
    },
    mean(): number {
      if (valueCount === 0) return Number.NaN
      let total = 0
      for (let offset = 0; offset < sampleCount; offset += 1) {
        const value = values[(firstIndex + offset) % size]
        if (Number.isFinite(value)) total += value
      }
      return total / valueCount
    },
    percentile(p: number): number {
      if (valueCount === 0) return Number.NaN
      let finiteCount = 0
      for (let offset = 0; offset < sampleCount; offset += 1) {
        const value = values[(firstIndex + offset) % size]
        if (Number.isFinite(value)) sorted[finiteCount++] = value
      }
      sorted.fill(Number.POSITIVE_INFINITY, finiteCount)
      sorted.sort()
      const rank = Math.max(1, Math.ceil(Math.min(1, Math.max(0, p)) * finiteCount))
      return sorted[rank - 1]
    },
    max(): number {
      let maximum = 0
      for (let offset = 0; offset < sampleCount; offset += 1) {
        const value = values[(firstIndex + offset) % size]
        if (Number.isFinite(value)) maximum = Math.max(maximum, value)
      }
      return maximum
    },
  }
}

export function createPerfMonitor(options: PerfMonitorOptions = {}): PerfMonitor {
  const intervalMs = options.intervalMs ?? 500
  const frameSamples = createRollingSamples(options.frameCapacity ?? 240)
  const inferenceSamples = createRollingSamples(options.inferenceCapacity ?? 120)
  const trackingSamples = createTimedSamples(512)
  const lossSamples = createTimedSamples(512)
  const snapshot: PerfSnapshot = {
    renderFps: 0,
    trackingFps: 0,
    inferenceFps: 0,
    validTrackingFps: 0,
    detectionRate: Number.NaN,
    trackingLossCount: 0,
    longestTrackingLossMs: 0,
    inputLatencyAverageMs: Number.NaN,
    inputLatencyP95Ms: Number.NaN,
    inferenceAverageMs: Number.NaN,
    inferenceP95Ms: Number.NaN,
    frameAverageMs: Number.NaN,
    frameP95Ms: Number.NaN,
    objects: 0,
    objectLabel: 'Objects',
    effects: 0,
    audioVoices: 0,
    heapUsedBytes: null,
    inferenceMode: null,
    inferenceDelegate: null,
  }

  let lastReportAt = 0
  let resetAt = 0
  let previousFrameAt: number | null = null
  let frameCount = 0
  let inferenceCount = 0
  let pendingRequestAt: number | null = null
  let lastValidAt: number | null = null

  return {
    reset(nowMs: number): void {
      frameSamples.clear()
      inferenceSamples.clear()
      trackingSamples.clear()
      lossSamples.clear()
      resetAt = nowMs
      lastReportAt = nowMs
      previousFrameAt = null
      frameCount = 0
      inferenceCount = 0
      pendingRequestAt = null
      lastValidAt = null
    },
    recordFrame(nowMs: number): void {
      if (previousFrameAt !== null) frameSamples.push(nowMs - previousFrameAt)
      previousFrameAt = nowMs
      frameCount += 1
    },
    recordInference(durationMs: number): void {
      inferenceSamples.push(durationMs)
      inferenceCount += 1
    },
    recordRequest(nowMs: number): void {
      pendingRequestAt = Number.isFinite(nowMs) ? nowMs : null
    },
    recordHandResult(nowMs: number, hasHand: boolean): void {
      if (!Number.isFinite(nowMs)) return
      const latency = pendingRequestAt !== null && nowMs >= pendingRequestAt
        ? nowMs - pendingRequestAt
        : Number.NaN
      pendingRequestAt = null
      trackingSamples.push(nowMs, latency, hasHand)

      if (hasHand) {
        if (lastValidAt !== null && nowMs - lastValidAt >= TRACKING_LOSS_MS) {
          lossSamples.push(nowMs, nowMs - lastValidAt, false)
        }
        lastValidAt = nowMs
      }
    },
    report(nowMs: number, counts: PerfCounts): PerfSnapshot | null {
      const elapsedMs = nowMs - lastReportAt
      if (elapsedMs < intervalMs) return null

      const elapsedSeconds = elapsedMs / 1_000
      const trackingWindowStart = nowMs - 10_000
      trackingSamples.pruneBefore(trackingWindowStart)
      lossSamples.pruneBefore(trackingWindowStart)
      snapshot.renderFps = frameCount / elapsedSeconds
      snapshot.trackingFps = inferenceCount / elapsedSeconds
      const trackingWindowMs = Math.min(10_000, Math.max(0, nowMs - resetAt))
      const trackingWindowSeconds = trackingWindowMs / 1_000
      snapshot.inferenceFps = trackingWindowSeconds > 0 ? trackingSamples.count / trackingWindowSeconds : 0
      snapshot.validTrackingFps = trackingWindowSeconds > 0 ? trackingSamples.flagCount / trackingWindowSeconds : 0
      snapshot.detectionRate = trackingSamples.count === 0
        ? Number.NaN
        : trackingSamples.flagCount / trackingSamples.count * 100
      const hasOngoingLoss = lastValidAt !== null && nowMs - lastValidAt >= TRACKING_LOSS_MS
      const ongoingLossMs = hasOngoingLoss ? nowMs - lastValidAt! : 0
      snapshot.trackingLossCount = lossSamples.count + (hasOngoingLoss ? 1 : 0)
      snapshot.longestTrackingLossMs = Math.max(lossSamples.max(), ongoingLossMs)
      snapshot.inputLatencyAverageMs = trackingSamples.mean()
      snapshot.inputLatencyP95Ms = trackingSamples.percentile(0.95)
      snapshot.inferenceAverageMs = inferenceSamples.mean()
      snapshot.inferenceP95Ms = inferenceSamples.percentile(0.95)
      snapshot.frameAverageMs = frameSamples.mean()
      snapshot.frameP95Ms = frameSamples.percentile(0.95)
      snapshot.objects = counts.objects
      snapshot.objectLabel = counts.objectLabel
      snapshot.effects = counts.effects
      snapshot.audioVoices = counts.audioVoices
      snapshot.heapUsedBytes = counts.heapUsedBytes
      snapshot.inferenceMode = counts.inferenceMode
      snapshot.inferenceDelegate = counts.inferenceDelegate

      lastReportAt = nowMs
      frameCount = 0
      inferenceCount = 0
      return snapshot
    },
  }
}

export function readHeapUsage(
  performanceLike: { memory?: { usedJSHeapSize?: number } } | null | undefined,
): number | null {
  const used = performanceLike?.memory?.usedJSHeapSize
  return typeof used === 'number' && Number.isFinite(used) && used >= 0 ? used : null
}

function formatValue(value: number, digits = 1): string {
  return Number.isFinite(value) ? value.toFixed(digits) : 'n/a'
}

export function formatPerfSnapshot(snapshot: PerfSnapshot): string {
  const heap = snapshot.heapUsedBytes === null
    ? 'n/a'
    : `${(snapshot.heapUsedBytes / (1024 * 1024)).toFixed(1)} MB`
  const detectionRate = Number.isFinite(snapshot.detectionRate)
    ? `${formatValue(snapshot.detectionRate)}%`
    : 'n/a'

  return [
    `Render FPS: ${formatValue(snapshot.renderFps)}`,
    `Hand tracking FPS: ${formatValue(snapshot.trackingFps)}`,
    `Inference FPS: ${formatValue(snapshot.inferenceFps)}`,
    `Valid tracking FPS: ${formatValue(snapshot.validTrackingFps)}`,
    `Detection rate: ${detectionRate}`,
    `Tracking losses: ${snapshot.trackingLossCount}`,
    `Longest tracking loss: ${formatValue(snapshot.longestTrackingLossMs)} ms`,
    `Input latency: avg ${formatValue(snapshot.inputLatencyAverageMs)} ms / p95 ${formatValue(snapshot.inputLatencyP95Ms)} ms`,
    `MediaPipe inference: avg ${formatValue(snapshot.inferenceAverageMs)} ms / p95 ${formatValue(snapshot.inferenceP95Ms)} ms`,
    `Frame time: avg ${formatValue(snapshot.frameAverageMs)} ms / p95 ${formatValue(snapshot.frameP95Ms)} ms`,
    `${snapshot.objectLabel}: ${snapshot.objects}  Effects: ${snapshot.effects}  Audio voices: ${snapshot.audioVoices}`,
    `Inference mode: ${snapshot.inferenceMode ?? 'n/a'}`,
    `Inference delegate: ${snapshot.inferenceDelegate ?? 'n/a'}`,
    `JS heap: ${heap}`,
  ].join('\n')
}

export async function copyTextToClipboard(
  clipboard: { writeText: (text: string) => Promise<void> } | null | undefined,
  text: string,
): Promise<boolean> {
  if (typeof clipboard?.writeText !== 'function') return false
  try {
    await clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function isDebugToggleKey(event: DebugKeyEvent): boolean {
  return event.key.toLowerCase() === 'd' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey
}