import { describe, expect, it } from 'vitest'
import {
  createSoundPlayer,
  MAX_VOICES,
  type AudioContextLike,
} from './audio'

class FakeParam {
  value = 0

  setValueAtTime(value: number): void {
    this.value = value
  }

  linearRampToValueAtTime(value: number): void {
    this.value = value
  }

  exponentialRampToValueAtTime(value: number): void {
    this.value = value
  }
}

class FakeNode {
  disconnected = false
  connectedTo: FakeNode[] = []

  connect(destination: FakeNode): FakeNode {
    this.connectedTo.push(destination)
    return destination
  }

  disconnect(): void {
    this.disconnected = true
  }
}

class FakeSource extends FakeNode {
  onended: (() => void) | null = null
  stopped = false
  started = false

  start(): void {
    this.started = true
  }

  stop(): void {
    this.stopped = true
  }

  finish(): void {
    this.onended?.()
  }
}

class FakeOscillator extends FakeSource {
  frequency = new FakeParam()
  type: OscillatorType = 'sine'
}

class FakeBufferSource extends FakeSource {
  buffer: { getChannelData: () => Float32Array } | null = null
}

class FakeGain extends FakeNode {
  gain = new FakeParam()
}

class FakeFilter extends FakeNode {
  frequency = new FakeParam()
  type: BiquadFilterType = 'lowpass'
}

class FakeCompressor extends FakeNode {
  threshold = new FakeParam()
  knee = new FakeParam()
  ratio = new FakeParam()
  attack = new FakeParam()
  release = new FakeParam()
}

class FakeAudioContext {
  currentTime = 0
  sampleRate = 44_100
  state: AudioContextLike['state'] = 'suspended'
  destination = new FakeNode()
  sources: FakeSource[] = []
  gains: FakeGain[] = []
  buffersCreated = 0
  resumeCalls = 0
  closeCalls = 0
  failResume = false

  createGain(): FakeGain {
    const gain = new FakeGain()
    this.gains.push(gain)
    return gain
  }

  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor()
  }

  createBuffer(_channels: number, length: number): { getChannelData: () => Float32Array } {
    this.buffersCreated += 1
    const data = new Float32Array(length)
    return { getChannelData: () => data }
  }

  createOscillator(): FakeOscillator {
    const source = new FakeOscillator()
    this.sources.push(source)
    return source
  }

  createBufferSource(): FakeBufferSource {
    const source = new FakeBufferSource()
    this.sources.push(source)
    return source
  }

  createBiquadFilter(): FakeFilter {
    return new FakeFilter()
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1
    if (this.failResume) throw new Error('Audio activation denied')
    this.state = 'running'
  }

  async close(): Promise<void> {
    this.closeCalls += 1
    this.state = 'closed'
  }

  finishSources(): void {
    for (const source of this.sources) source.finish()
  }
}

class FakeStorage {
  values = new Map<string, string>()
  fail = false

  getItem(key: string): string | null {
    if (this.fail) throw new Error('Storage unavailable')
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    if (this.fail) throw new Error('Storage unavailable')
    this.values.set(key, value)
  }
}

describe('procedural sound player', () => {
  it('restores and persists mute preference without failing on storage errors', () => {
    const storage = new FakeStorage()
    storage.values.set('gestura.muted', 'true')
    const player = createSoundPlayer({ storage, createContext: () => new FakeAudioContext() })
    expect(player.muted).toBe(true)
    player.setMuted(false)
    expect(storage.values.get('gestura.muted')).toBe('false')
    player.toggleMuted()
    expect(player.muted).toBe(true)

    storage.fail = true
    expect(() => player.setMuted(false)).not.toThrow()
    expect(() => player.toggleMuted()).not.toThrow()
  })

  it('does not make or queue sounds while muted or locked and reuses an unlocked context', async () => {
    const context = new FakeAudioContext()
    let creations = 0
    const player = createSoundPlayer({ createContext: () => { creations += 1; return context } })
    player.play('pop')
    expect(creations).toBe(0)

    player.setMuted(true)
    expect(await player.unlock()).toBe(false)
    player.play('pop')
    expect(creations).toBe(0)

    player.setMuted(false)
    expect(await player.unlock()).toBe(true)
    expect(await player.unlock()).toBe(true)
    expect(creations).toBe(1)
    expect(context.resumeCalls).toBe(1)

    context.state = 'suspended'
    player.play('pop')
    expect(player.activeVoiceCount).toBe(0)
  })

  it('limits overlapping voices and disconnects nodes when sources finish', async () => {
    const context = new FakeAudioContext()
    const player = createSoundPlayer({ createContext: () => context, storage: null })
    await player.unlock()
    for (let index = 0; index < MAX_VOICES + 3; index += 1) player.play('pop')

    expect(player.activeVoiceCount).toBe(MAX_VOICES)
    expect(context.sources).toHaveLength(MAX_VOICES)
    context.sources[0]!.finish()
    expect(player.activeVoiceCount).toBe(MAX_VOICES - 1)
    expect(context.sources[0]!.disconnected).toBe(true)

    player.play('chime')
    expect(player.activeVoiceCount).toBe(MAX_VOICES)
    expect(context.buffersCreated).toBe(1)
  })

  it('synthesizes every sound type using the shared noise buffer and frees finished groups', async () => {
    const context = new FakeAudioContext()
    const player = createSoundPlayer({ createContext: () => context, storage: null })
    await player.unlock()
    for (const sound of ['pop', 'chime', 'explosion', 'crack', 'beep', 'start', 'tick', 'complete'] as const) {
      player.play(sound)
    }

    expect(player.activeVoiceCount).toBe(MAX_VOICES)
    expect(context.buffersCreated).toBe(1)
    context.finishSources()
    expect(player.activeVoiceCount).toBe(0)
    expect(context.sources.every((source) => source.disconnected)).toBe(true)
  })

  it('treats a denied audio resume as optional and non-fatal', async () => {
    const context = new FakeAudioContext()
    context.failResume = true
    const player = createSoundPlayer({ createContext: () => context, storage: null })
    await expect(player.unlock()).resolves.toBe(false)
    expect(player.unlocked).toBe(false)
    expect(() => player.play('pop')).not.toThrow()
    expect(player.activeVoiceCount).toBe(0)
  })

  it('handles unsupported audio and closes its single context cleanly', async () => {
    const unavailable = createSoundPlayer({ createContext: () => null, storage: null })
    expect(await unavailable.unlock()).toBe(false)
    expect(unavailable.available).toBe(false)
    expect(() => unavailable.play('explosion')).not.toThrow()

    const context = new FakeAudioContext()
    const player = createSoundPlayer({ createContext: () => context, storage: null })
    await player.unlock()
    player.play('explosion')
    player.close()
    expect(context.closeCalls).toBe(1)
    expect(player.activeVoiceCount).toBe(0)
    expect(context.sources.every((source) => source.disconnected)).toBe(true)
  })
})