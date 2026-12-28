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