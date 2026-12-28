import { describe, expect, it } from 'vitest'
import { createGame, PLAY_DURATION_MS, type GameEffect, type GameState } from './game'
import {
  collectSoundEvents,
  createSoundPlayer,
  MAX_VOICES,
  type AudioContextLike,
  type SoundId,
} from './audio'

function effect(type: GameEffect['type'], kind: GameEffect['kind']): GameEffect {
  return {
    type,
    x: 100,
    y: 300,
    atMs: 100,
    basketCenterX: 100,
    points: kind === 'normal' ? 10 : kind === 'golden' ? 30 : -20,
    kind,
  }
}

function collect(previous: GameState, next: GameState): SoundId[] {
  const sounds: SoundId[] = []
  collectSoundEvents(previous, next, sounds)
  return sounds
}

function phaseState(phase: GameState['phase'], lastUpdateAt: number, playClockMs = 0): GameState {
  return {
    ...createGame(),
    phase,
    phaseStartedAt: 0,
    lastUpdateAt,
    playClockMs,
  }
}

describe('sound event collection', () => {
  it('maps new catches to one matching sound and does not replay existing effects', () => {
    const previous = createGame()
    const next = {
      ...previous,
      effects: [effect('catch', 'normal'), effect('catch', 'golden'), effect('catch', 'bomb')],
    }
    const sounds: SoundId[] = ['tick']

    collectSoundEvents(previous, next, sounds)
    expect(sounds).toEqual(['pop', 'chime', 'explosion'])
    collectSoundEvents(next, next, sounds)
    expect(sounds).toEqual([])
  })

  it('plays a subtle crack for missed eggs and stays silent for missed bombs', () => {
    const previous = createGame()
    expect(collect(previous, { ...previous, effects: [effect('break', 'normal')] })).toEqual(['crack'])
    expect(collect(previous, { ...previous, effects: [effect('break', 'golden')] })).toEqual(['crack'])
    expect(collect(previous, { ...previous, effects: [effect('break', 'bomb')] })).toEqual([])
  })

  it('beeps at each countdown second and plays a distinct start beep', () => {
    const practice = phaseState('practice', 0)
    const countdown3 = phaseState('countdown', 0)
    const countdown2 = phaseState('countdown', 1_000)
    const countdown1 = phaseState('countdown', 2_000)
    const play = phaseState('play', 3_000)

    expect(collect(practice, countdown3)).toEqual(['beep'])
    expect(collect(countdown3, countdown2)).toEqual(['beep'])
    expect(collect(countdown2, countdown1)).toEqual(['beep'])
    expect(collect(countdown1, play)).toEqual(['start'])
  })

  it('ticks once for each crossed final-second boundary, but not while paused', () => {
    const before = phaseState('play', 0, PLAY_DURATION_MS - 11_000)
    const after = phaseState('play', 0, PLAY_DURATION_MS - 1_000)
    expect(collect(before, after)).toEqual(Array.from({ length: 10 }, () => 'tick'))
    expect(collect(after, phaseState('paused', 100, after.playClockMs))).toEqual([])
    expect(collect(phaseState('paused', 100), phaseState('resuming', 100))).toEqual(['beep'])
    expect(collect(phaseState('resuming', 2_000), phaseState('play', 2_000))).toEqual(['start'])
  })

  it('plays the completion sound once when results begin', () => {
    const play = phaseState('play', 0, PLAY_DURATION_MS - 100)
    const results = phaseState('results', 60_000, PLAY_DURATION_MS)
    expect(collect(play, results)).toEqual(['complete'])
    expect(collect(results, results)).toEqual([])
  })
})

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