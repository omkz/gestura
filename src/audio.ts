import { phaseRemainingMs, remainingPlayMs, type GameState } from './game'

export type SoundId = 'pop' | 'chime' | 'explosion' | 'crack' | 'beep' | 'start' | 'tick' | 'complete'

export const MAX_VOICES = 8

const MUTE_STORAGE_KEY = 'gestura.muted'
const MASTER_GAIN = 0.4

interface AudioParamLike {
  value: number
  setValueAtTime(value: number, time: number): void
  linearRampToValueAtTime(value: number, time: number): void
  exponentialRampToValueAtTime(value: number, time: number): void
}

interface AudioNodeLike {
  connect(destination: AudioNodeLike): AudioNodeLike
  disconnect(): void
}

interface AudioSourceLike extends AudioNodeLike {
  onended: (() => void) | null
  start(when?: number): void
  stop(when?: number): void
}

interface AudioGainNodeLike extends AudioNodeLike {
  gain: AudioParamLike
}

interface AudioOscillatorNodeLike extends AudioSourceLike {
  frequency: AudioParamLike
  type: OscillatorType
}

interface AudioBufferLike {
  getChannelData(channel: number): Float32Array
}

interface AudioBufferSourceNodeLike extends AudioSourceLike {
  buffer: AudioBufferLike | null
}

interface AudioBiquadFilterNodeLike extends AudioNodeLike {
  frequency: AudioParamLike
  type: BiquadFilterType
}

interface DynamicsCompressorNodeLike extends AudioNodeLike {
  threshold: AudioParamLike
  knee: AudioParamLike
  ratio: AudioParamLike
  attack: AudioParamLike
  release: AudioParamLike
}

export interface AudioContextLike {
  currentTime: number
  sampleRate: number
  state: 'suspended' | 'running' | 'closed'
  destination: AudioNodeLike
  createGain(): AudioGainNodeLike
  createDynamicsCompressor(): DynamicsCompressorNodeLike
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike
  createOscillator(): AudioOscillatorNodeLike
  createBufferSource(): AudioBufferSourceNodeLike
  createBiquadFilter(): AudioBiquadFilterNodeLike
  resume(): Promise<void>
  close(): Promise<void>
  addEventListener?(type: 'statechange', listener: () => void): void
  removeEventListener?(type: 'statechange', listener: () => void): void
}

export interface SoundStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface SoundPlayerOptions {
  createContext?: () => AudioContextLike | null
  storage?: SoundStorage | null
}

export interface SoundPlayer {
  readonly muted: boolean
  readonly available: boolean
  readonly unlocked: boolean
  readonly activeVoiceCount: number
  setMuted(muted: boolean): void
  toggleMuted(): boolean
  unlock(): Promise<boolean>
  play(sound: SoundId): void
  onChange(listener: () => void): () => void
  close(): void
}

interface VoiceGroup {
  sources: AudioSourceLike[]
  nodes: AudioNodeLike[]
  endedSources: number
  released: boolean
}

function hasBrowserAudio(): boolean {
  return typeof globalThis.AudioContext === 'function'
}

function createBrowserContext(): AudioContextLike | null {
  if (!hasBrowserAudio()) return null
  return new globalThis.AudioContext() as unknown as AudioContextLike
}

function browserStorage(): SoundStorage | null {
  try {
    return globalThis.localStorage
  } catch {
    return null
  }
}

function closeContext(context: AudioContextLike): void {
  try {
    void context.close().catch(() => undefined)
  } catch {
    // Audio shutdown is best effort when a browser rejects or throws on close.
  }
}

function readMuted(storage: SoundStorage | null): boolean {
  try {
    return storage?.getItem(MUTE_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export function collectSoundEvents(previous: GameState, next: GameState, out: SoundId[]): void {
  out.length = 0

  for (const effect of next.effects) {
    if (previous.effects.includes(effect)) continue
    if (effect.type === 'catch') {
      out.push(effect.kind === 'golden' ? 'chime' : effect.kind === 'bomb' ? 'explosion' : 'pop')
    } else if (effect.kind !== 'bomb') {
      out.push('crack')
    }
  }

  if (next.phase === 'countdown' || next.phase === 'resuming') {
    const previousSecond = previous.phase === next.phase
      ? Math.ceil(phaseRemainingMs(previous) / 1_000)
      : 0
    const nextSecond = Math.ceil(phaseRemainingMs(next) / 1_000)
    if (nextSecond >= 1 && nextSecond <= 3 && nextSecond !== previousSecond) out.push('beep')
  }

  if (next.phase === 'play' && (previous.phase === 'countdown' || previous.phase === 'resuming')) {
    out.push('start')
  }

  if (next.phase === 'play' && previous.phase === 'play') {
    const previousSecond = Math.ceil(remainingPlayMs(previous) / 1_000)
    const nextSecond = Math.ceil(remainingPlayMs(next) / 1_000)
    for (let second = Math.min(10, previousSecond - 1); second >= Math.max(1, nextSecond); second -= 1) {
      out.push('tick')
    }
  }

  if (next.phase === 'results' && previous.phase !== 'results') out.push('complete')
}

export function createSoundPlayer(options: SoundPlayerOptions = {}): SoundPlayer {
  const contextFactory = options.createContext ?? createBrowserContext
  const storage = options.storage === undefined ? browserStorage() : options.storage
  const listeners = new Set<() => void>()
  const groups = new Set<VoiceGroup>()
  let context: AudioContextLike | null = null
  let masterGain: AudioGainNodeLike | null = null
  let compressor: DynamicsCompressorNodeLike | null = null
  let noiseBuffer: AudioBufferLike | null = null
  let muted = readMuted(storage)
  let available = options.createContext !== undefined || hasBrowserAudio()
  let disposed = false
  let resumePromise: Promise<boolean> | null = null

  const notifyChange = (): void => {
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        // A UI update must not interrupt game audio or state changes.
      }
    }
  }

  const releaseGroup = (group: VoiceGroup): void => {
    if (group.released) return
    group.released = true
    for (const node of group.nodes) {
      try {
        node.disconnect()
      } catch {
        // Disconnected nodes are already safe to ignore.
      }
    }
    groups.delete(group)
  }

  const stopActiveVoices = (): void => {
    for (const group of groups) {
      for (const source of group.sources) {
        try {
          source.stop()
        } catch {
          // A source that already ended needs no additional cleanup.
        }
      }
      releaseGroup(group)
    }
  }

  const onContextStateChange = (): void => {
    if (context?.state === 'closed') available = false
    if (context?.state !== 'running') stopActiveVoices()
    notifyChange()
  }

  const initializeContext = (): AudioContextLike | null => {
    if (context !== null) return context
    if (!available || disposed) return null

    let created: AudioContextLike | null = null
    try {
      created = contextFactory()
      if (created === null) {
        available = false
        notifyChange()
        return null
      }

      const gain = created.createGain()
      const dynamics = created.createDynamicsCompressor()
      gain.gain.setValueAtTime(MASTER_GAIN, created.currentTime)
      dynamics.threshold.setValueAtTime(-18, created.currentTime)
      dynamics.knee.setValueAtTime(10, created.currentTime)
      dynamics.ratio.setValueAtTime(5, created.currentTime)
      dynamics.attack.setValueAtTime(0.003, created.currentTime)
      dynamics.release.setValueAtTime(0.18, created.currentTime)
      gain.connect(dynamics)
      dynamics.connect(created.destination)

      const buffer = created.createBuffer(1, Math.ceil(created.sampleRate * 0.5), created.sampleRate)
      const noise = buffer.getChannelData(0)
      for (let index = 0; index < noise.length; index += 1) noise[index] = Math.random() * 2 - 1

      context = created
      masterGain = gain
      compressor = dynamics
      noiseBuffer = buffer
      created.addEventListener?.('statechange', onContextStateChange)
      return created
    } catch {
      if (created !== null) closeContext(created)
      context = null
      masterGain = null
      compressor = null
      noiseBuffer = null
      available = false
      notifyChange()
      return null
    }
  }

  const scheduleEnvelope = (gain: AudioGainNodeLike, now: number, duration: number, peak: number): void => {
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(peak, now + Math.min(0.01, duration * 0.15))
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
  }

  const makeEnvelope = (ctx: AudioContextLike, group: VoiceGroup, duration: number, peak: number): AudioGainNodeLike => {
    const gain = ctx.createGain()
    group.nodes.push(gain)
    gain.connect(masterGain!)
    scheduleEnvelope(gain, ctx.currentTime, duration, peak)
    return gain
  }

  const startSource = (group: VoiceGroup, source: AudioSourceLike, now: number, duration: number): void => {
    group.sources.push(source)
    group.nodes.push(source)
    source.onended = () => {
      if (group.released) return
      group.endedSources += 1
      if (group.endedSources >= group.sources.length) releaseGroup(group)
    }
    source.start(now)
    source.stop(now + duration)
  }

  const addTone = (
    ctx: AudioContextLike,
    group: VoiceGroup,
    startFrequency: number,
    endFrequency: number,
    duration: number,
    peak: number,
    waveform: OscillatorType = 'sine',
  ): void => {
    const now = ctx.currentTime
    const oscillator = ctx.createOscillator()
    const gain = makeEnvelope(ctx, group, duration, peak)
    oscillator.type = waveform
    oscillator.frequency.setValueAtTime(startFrequency, now)
    if (endFrequency !== startFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, now + duration)
    oscillator.connect(gain)
    startSource(group, oscillator, now, duration)
  }

  const addNoise = (
    ctx: AudioContextLike,
    group: VoiceGroup,
    duration: number,
    peak: number,
    cutoff: number,
  ): void => {
    const now = ctx.currentTime
    const source = ctx.createBufferSource()
    const filter = ctx.createBiquadFilter()
    const gain = makeEnvelope(ctx, group, duration, peak)
    source.buffer = noiseBuffer
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(cutoff, now)
    source.connect(filter)
    filter.connect(gain)
    group.nodes.push(filter)
    startSource(group, source, now, duration)
  }

  const buildSound = (ctx: AudioContextLike, group: VoiceGroup, sound: SoundId): void => {
    switch (sound) {
      case 'pop':
        addTone(ctx, group, 640, 185, 0.13, 0.12, 'triangle')
        break
      case 'chime':
        addTone(ctx, group, 880, 880, 0.48, 0.075)
        addTone(ctx, group, 1_108, 1_108, 0.52, 0.06)
        addTone(ctx, group, 1_320, 1_320, 0.58, 0.045)
        break
      case 'explosion':
        addNoise(ctx, group, 0.28, 0.13, 850)
        addTone(ctx, group, 100, 42, 0.3, 0.075, 'sawtooth')
        break
      case 'crack':
        addNoise(ctx, group, 0.15, 0.065, 2_400)
        break
      case 'beep':
        addTone(ctx, group, 740, 740, 0.09, 0.075)
        break
      case 'start':
        addTone(ctx, group, 1_046, 1_046, 0.16, 0.09)
        break
      case 'tick':
        addTone(ctx, group, 1_180, 960, 0.045, 0.045, 'triangle')
        break
      case 'complete':
        addTone(ctx, group, 523, 523, 0.36, 0.055)
        addTone(ctx, group, 659, 659, 0.4, 0.045)
        addTone(ctx, group, 784, 784, 0.44, 0.035)
        break
    }
  }

  const setMuted = (nextMuted: boolean): void => {
    if (muted === nextMuted) return
    muted = nextMuted
    try {
      storage?.setItem(MUTE_STORAGE_KEY, String(muted))
    } catch {
      // Audio remains usable if local storage is unavailable.
    }
    if (muted) stopActiveVoices()
    notifyChange()
  }

  return {
    get muted() {
      return muted
    },
    get available() {
      return available && !disposed
    },
    get unlocked() {
      return context?.state === 'running'
    },
    get activeVoiceCount() {
      return groups.size
    },
    setMuted,
    toggleMuted() {
      setMuted(!muted)
      return muted
    },
    async unlock() {
      if (disposed || muted || !available) return false
      const ctx = initializeContext()
      if (ctx === null) return false
      if (ctx.state === 'running') return true
      if (ctx.state === 'closed') {
        available = false
        notifyChange()
        return false
      }
      if (resumePromise !== null) return resumePromise

      try {
        let resuming: Promise<boolean>
        resuming = ctx.resume()
          .then(() => {
            const unlocked = context === ctx && ctx.state === 'running'
            notifyChange()
            return unlocked
          })
          .catch(() => {
            notifyChange()
            return false
          })
          .finally(() => {
            if (resumePromise === resuming) resumePromise = null
          })
        resumePromise = resuming
        return resuming
      } catch {
        notifyChange()
        return false
      }
    },
    play(sound) {
      if (muted || disposed || context?.state !== 'running' || groups.size >= MAX_VOICES) return
      const group: VoiceGroup = { sources: [], nodes: [], endedSources: 0, released: false }
      groups.add(group)
      try {
        buildSound(context, group, sound)
      } catch {
        for (const source of group.sources) {
          try {
            source.stop()
          } catch {
            // Partial sound creation is discarded below.
          }
        }
        releaseGroup(group)
      }
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close() {
      if (disposed) return
      disposed = true
      stopActiveVoices()
      if (context !== null) {
        context.removeEventListener?.('statechange', onContextStateChange)
        try {
          masterGain?.disconnect()
          compressor?.disconnect()
        } catch {
          // Shutdown is best effort; finished voices are already disconnected.
        }
        closeContext(context)
      }
      context = null
      masterGain = null
      compressor = null
      noiseBuffer = null
      notifyChange()
    },
  }
}