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
  report(nowMs: number, counts: PerfCounts): PerfSnapshot | null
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

export function createPerfMonitor(options: PerfMonitorOptions = {}): PerfMonitor {
  const intervalMs = options.intervalMs ?? 500
  const frameSamples = createRollingSamples(options.frameCapacity ?? 240)
  const inferenceSamples = createRollingSamples(options.inferenceCapacity ?? 120)
  const snapshot: PerfSnapshot = {
    renderFps: 0,
    trackingFps: 0,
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
  let previousFrameAt: number | null = null
  let frameCount = 0
  let inferenceCount = 0

  return {
    reset(nowMs: number): void {
      frameSamples.clear()
      inferenceSamples.clear()
      lastReportAt = nowMs
      previousFrameAt = null
      frameCount = 0
      inferenceCount = 0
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
    report(nowMs: number, counts: PerfCounts): PerfSnapshot | null {
      const elapsedMs = nowMs - lastReportAt
      if (elapsedMs < intervalMs) return null

      const elapsedSeconds = elapsedMs / 1_000
      snapshot.renderFps = frameCount / elapsedSeconds
      snapshot.trackingFps = inferenceCount / elapsedSeconds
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

  return [
    `Render FPS: ${formatValue(snapshot.renderFps)}`,
    `Hand tracking FPS: ${formatValue(snapshot.trackingFps)}`,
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