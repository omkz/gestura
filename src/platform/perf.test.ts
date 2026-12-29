import { describe, expect, it, vi } from 'vitest'
import {
  createPerfMonitor,
  createRollingSamples,
  copyTextToClipboard,
  formatPerfSnapshot,
  isDebugToggleKey,
  readHeapUsage,
  type PerfCounts,
} from './perf'

const counts: PerfCounts = {
  objects: 2,
  objectLabel: 'Eggs',
  effects: 1,
  audioVoices: 3,
  heapUsedBytes: 2 * 1024 * 1024,
  inferenceMode: 'Worker',
  inferenceDelegate: 'GPU',
}

describe('rolling performance samples', () => {
  it('keeps only the newest bounded samples and calculates mean and p95', () => {
    const samples = createRollingSamples(3)
    samples.push(1)
    samples.push(2)
    samples.push(3)
    samples.push(4)

    expect(samples.count).toBe(3)
    expect(samples.mean()).toBe(3)
    expect(samples.percentile(0.95)).toBe(4)
  })

  it('reports empty values as NaN and clears its window', () => {
    const samples = createRollingSamples(2)
    expect(samples.mean()).toBeNaN()
    expect(samples.percentile(0.95)).toBeNaN()

    samples.push(8)
    samples.clear()
    expect(samples.count).toBe(0)
    expect(samples.mean()).toBeNaN()
  })
})

describe('performance monitor', () => {
  it('reports rates, rolling timings and live counts every 500 ms into one reused snapshot', () => {
    const monitor = createPerfMonitor()
    monitor.reset(0)
    monitor.recordFrame(0)
    monitor.recordFrame(10)
    monitor.recordFrame(30)
    monitor.recordFrame(60)
    monitor.recordInference(8)
    monitor.recordInference(12)

    expect(monitor.report(499, counts)).toBeNull()
    const first = monitor.report(500, counts)!
    expect(first.renderFps).toBe(8)
    expect(first.trackingFps).toBe(4)
    expect(first.frameAverageMs).toBe(20)
    expect(first.frameP95Ms).toBe(30)
    expect(first.inferenceAverageMs).toBe(10)
    expect(first.inferenceP95Ms).toBe(12)
    expect(first).toMatchObject(counts)

    monitor.recordFrame(510)
    monitor.recordFrame(530)
    monitor.recordInference(6)
    const second = monitor.report(1_000, { ...counts, objects: 4 })!
    expect(second).toBe(first)
    expect(second.renderFps).toBe(4)
    expect(second.trackingFps).toBe(2)
    expect(second.objects).toBe(4)
    expect(second.frameAverageMs).toBe(106)
    expect(second.frameP95Ms).toBe(450)
    expect(second.inferenceAverageMs).toBe(26 / 3)
  })

  it('resets sample history and rate windows when monitoring is enabled again', () => {
    const monitor = createPerfMonitor()
    monitor.reset(10)
    monitor.recordFrame(20)
    monitor.recordInference(9)
    monitor.reset(1_000)
    monitor.recordFrame(1_010)

    const snapshot = monitor.report(1_500, counts)!
    expect(snapshot.renderFps).toBe(2)
    expect(snapshot.trackingFps).toBe(0)
    expect(snapshot.inferenceAverageMs).toBeNaN()
    expect(snapshot.frameAverageMs).toBeNaN()
  })

  it('counts completed results and valid detections without treating render frames as missing results', () => {
    const monitor = createPerfMonitor()
    monitor.reset(0)
    monitor.recordFrame(0)
    monitor.recordInference(8)
    monitor.recordHandResult(100, true)
    monitor.recordFrame(250)
    monitor.recordFrame(500)
    monitor.recordInference(12)
    monitor.recordHandResult(600, false)

    const snapshot = monitor.report(1_000, counts)!
    expect(snapshot.inferenceFps).toBe(2)
    expect(snapshot.validTrackingFps).toBe(1)
    expect(snapshot.detectionRate).toBe(50)
    expect(snapshot.trackingLossCount).toBe(1)
    expect(snapshot.longestTrackingLossMs).toBe(900)
  })

  it('limits tracking metrics to the latest ten seconds', () => {
    const monitor = createPerfMonitor()
    monitor.reset(0)
    monitor.recordInference(4)
    monitor.recordHandResult(100, true)
    monitor.recordInference(5)
    monitor.recordHandResult(500, false)
    monitor.recordInference(6)
    monitor.recordHandResult(1_001, false)

    const snapshot = monitor.report(10_501, counts)!
    expect(snapshot.inferenceFps).toBeCloseTo(0.1)
    expect(snapshot.validTrackingFps).toBe(0)
    expect(snapshot.detectionRate).toBe(0)
  })

  it('counts each loss once, tracks its longest duration, and ignores sub-threshold gaps', () => {
    const monitor = createPerfMonitor({ intervalMs: 1 })
    monitor.reset(0)
    monitor.recordHandResult(1_000, true)
    expect(monitor.report(1_249, counts)!.trackingLossCount).toBe(0)
    expect(monitor.report(1_250, counts)!.longestTrackingLossMs).toBe(250)

    monitor.recordHandResult(1_300, true)
    expect(monitor.report(1_300, counts)!.trackingLossCount).toBe(1)
    expect(monitor.report(1_549, counts)!.trackingLossCount).toBe(1)
    const ongoingLoss = monitor.report(1_550, counts)!
    expect(ongoingLoss.trackingLossCount).toBe(2)
    expect(ongoingLoss.longestTrackingLossMs).toBe(300)
    monitor.recordHandResult(1_650, true)
    const recovered = monitor.report(1_650, counts)!
    expect(recovered.trackingLossCount).toBe(2)
    expect(recovered.longestTrackingLossMs).toBe(350)

    for (let time = 1_850; time <= 11_650; time += 200) {
      monitor.recordHandResult(time, true)
    }
    const expiredLosses = monitor.report(11_651, counts)!
    expect(expiredLosses.trackingLossCount).toBe(0)
    expect(expiredLosses.longestTrackingLossMs).toBe(0)
  })

  it('measures request-to-consumption latency and ignores results without a request', () => {
    const monitor = createPerfMonitor()
    monitor.reset(0)
    monitor.recordRequest(100)
    monitor.recordHandResult(150, true)
    monitor.recordHandResult(200, false)
    monitor.recordRequest(300)
    monitor.recordHandResult(450, true)

    const snapshot = monitor.report(500, counts)!
    expect(snapshot.inputLatencyAverageMs).toBe(100)
    expect(snapshot.inputLatencyP95Ms).toBe(150)
  })

  it('clears tracking samples, loss state, and pending requests on reset', () => {
    const monitor = createPerfMonitor()
    monitor.reset(0)
    monitor.recordRequest(100)
    monitor.recordHandResult(150, true)
    monitor.recordRequest(200)
    monitor.reset(1_000)
    monitor.recordHandResult(1_250, true)

    const snapshot = monitor.report(1_500, counts)!
    expect(snapshot.inferenceFps).toBe(2)
    expect(snapshot.validTrackingFps).toBe(2)
    expect(snapshot.detectionRate).toBe(100)
    expect(snapshot.trackingLossCount).toBe(1)
    expect(snapshot.longestTrackingLossMs).toBe(250)
    expect(snapshot.inputLatencyAverageMs).toBeNaN()
    expect(snapshot.inputLatencyP95Ms).toBeNaN()
  })
})

describe('performance display helpers', () => {
  it('reads heap size only when supported and formats unavailable metrics as n/a', () => {
    expect(readHeapUsage({ memory: { usedJSHeapSize: 1_048_576 } })).toBe(1_048_576)
    expect(readHeapUsage({})).toBeNull()
    expect(readHeapUsage({ memory: { usedJSHeapSize: Number.NaN } })).toBeNull()

    const monitor = createPerfMonitor()
    monitor.reset(0)
    const snapshot = monitor.report(500, {
      objects: 0,
      objectLabel: 'Eggs',
      effects: 0,
      audioVoices: 0,
      heapUsedBytes: null,
      inferenceMode: null,
      inferenceDelegate: null,
    })!
    const text = formatPerfSnapshot(snapshot)
    expect(text).toContain('Render FPS: 0.0')
    expect(text).toContain('Inference FPS: 0.0')
    expect(text).toContain('Valid tracking FPS: 0.0')
    expect(text).toContain('Detection rate: n/a')
    expect(text).toContain('Tracking losses: 0')
    expect(text).toContain('Longest tracking loss: 0.0 ms')
    expect(text).toContain('Input latency: avg n/a ms / p95 n/a ms')
    expect(text).toContain('MediaPipe inference: avg n/a ms / p95 n/a ms')
    expect(text).toContain('Inference mode: n/a')
    expect(text).toContain('Inference delegate: n/a')
    expect(text).toContain('JS heap: n/a')
    expect(text).toContain('Eggs: 0  Effects: 0  Audio voices: 0')

    expect(formatPerfSnapshot({ ...snapshot, inferenceMode: 'Worker' })).toContain('Inference mode: Worker')
    expect(formatPerfSnapshot({ ...snapshot, inferenceMode: 'Main Thread' })).toContain('Inference mode: Main Thread')
    expect(formatPerfSnapshot({ ...snapshot, inferenceDelegate: 'GPU' })).toContain('Inference delegate: GPU')
    expect(formatPerfSnapshot({ ...snapshot, inferenceDelegate: 'CPU' })).toContain('Inference delegate: CPU')
  })

  it('copies current metrics and reports unavailable or failed clipboard writes', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    expect(await copyTextToClipboard({ writeText }, 'current metrics')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('current metrics')
    expect(await copyTextToClipboard(undefined, 'metrics')).toBe(false)
    expect(await copyTextToClipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) }, 'metrics')).toBe(false)
    expect(await copyTextToClipboard({ writeText: () => { throw new Error('unavailable') } }, 'metrics')).toBe(false)
  })

  it('toggles only on an unmodified, non-repeated D key press', () => {
    expect(isDebugToggleKey({ key: 'd' })).toBe(true)
    expect(isDebugToggleKey({ key: 'D' })).toBe(true)
    expect(isDebugToggleKey({ key: 'd', repeat: true })).toBe(false)
    expect(isDebugToggleKey({ key: 'd', ctrlKey: true })).toBe(false)
    expect(isDebugToggleKey({ key: 'd', metaKey: true })).toBe(false)
    expect(isDebugToggleKey({ key: 'd', altKey: true })).toBe(false)
    expect(isDebugToggleKey({ key: 'x' })).toBe(false)
  })
})