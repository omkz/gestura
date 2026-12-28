import './style.css'
import { collectSoundEvents, createSoundPlayer, type SoundId } from './audio'
import { createGame, resetGame, updateGame } from './game'
import { createHandTracker, type HandTracker, type HandWorkerPort } from './hand'
import {
  copyTextToClipboard,
  createPerfMonitor,
  formatPerfSnapshot,
  isDebugToggleKey,
  readHeapUsage,
} from './perf'
import { classifyHand, drawPreview, isPreviewToggleKey, palmPoint, previewSize, shouldDrawPreview } from './preview'
import { renderGame } from './render'
import { computeStageLayout } from './layout'

const app = document.querySelector<HTMLElement>('#app')!
const stage = document.querySelector<HTMLElement>('#stage')!
const canvas = document.querySelector<HTMLCanvasElement>('#playfield')!
const context = canvas.getContext('2d')!
const dock = document.querySelector<HTMLElement>('#dock')!
const previewCanvas = document.querySelector<HTMLCanvasElement>('#camera-preview')!
const previewContext = previewCanvas.getContext('2d')!
const video = document.querySelector<HTMLVideoElement>('#camera-video')!
const status = document.querySelector<HTMLParagraphElement>('#status')!
const retryButton = document.querySelector<HTMLButtonElement>('#retry')!
const soundToggle = document.querySelector<HTMLButtonElement>('#sound-toggle')!
const fullscreenToggle = document.querySelector<HTMLButtonElement>('#fullscreen-toggle')!
const debugOverlay = document.querySelector<HTMLDivElement>('#debug-overlay')!
const debugCopy = document.querySelector<HTMLButtonElement>('#debug-copy')!
const debugMetrics = document.querySelector<HTMLPreElement>('#debug-metrics')!
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
const renderOptions = { reducedMotion: motionPreference.matches }
const soundPlayer = createSoundPlayer()
const soundEvents: SoundId[] = []
const perfMonitor = createPerfMonitor()
const perfCounts = {
  eggs: 0,
  effects: 0,
  audioVoices: 0,
  heapUsedBytes: null as number | null,
  inferenceMode: null as string | null,
  inferenceDelegate: null as string | null,
}

motionPreference.addEventListener('change', (event) => {
  renderOptions.reducedMotion = event.matches
})

let game = createGame()
let tracker: HandTracker | null = null
let cameraStream: MediaStream | null = null
let sessionAbortController: AbortController | null = null
let sessionId = 0
let animationFrame: number | null = null
let debugEnabled = false
let previewEnabled = true
let copyFeedbackTimeout: number | null = null

function applyStageLayout(): void {
  const layout = computeStageLayout(app.clientWidth, app.clientHeight, dock.offsetWidth, dock.offsetHeight)
  stage.style.left = `${layout.x}px`
  stage.style.top = `${layout.y}px`
  stage.style.width = `${layout.width}px`
  stage.style.height = `${layout.height}px`
}

function updateFullscreenToggle(): void {
  const supported = typeof app.requestFullscreen === 'function' && typeof document.exitFullscreen === 'function'
  fullscreenToggle.hidden = !supported
  const isFullscreen = document.fullscreenElement === app
  fullscreenToggle.textContent = isFullscreen ? 'Exit full' : 'Fullscreen'
  fullscreenToggle.setAttribute('aria-label', isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen')
  fullscreenToggle.setAttribute('aria-pressed', String(isFullscreen))
}

function updatePreviewVisibility(): void {
  previewCanvas.hidden = !previewEnabled || cameraStream === null || video.videoWidth === 0 || video.videoHeight === 0
}

function updateSoundToggle(): void {
  soundToggle.disabled = !soundPlayer.available
  soundToggle.setAttribute('aria-pressed', String(!soundPlayer.muted))
  if (!soundPlayer.available) {
    soundToggle.textContent = 'No audio'
    soundToggle.setAttribute('aria-label', 'Game audio unavailable')
  } else if (soundPlayer.muted) {
    soundToggle.textContent = 'Sound off'
    soundToggle.setAttribute('aria-label', 'Unmute game sounds')
  } else if (!soundPlayer.unlocked) {
    soundToggle.textContent = 'Enable sound'
    soundToggle.setAttribute('aria-label', 'Enable game sounds')
  } else {
    soundToggle.textContent = 'Sound on'
    soundToggle.setAttribute('aria-label', 'Mute game sounds')
  }
}

function advanceGame(sample: number | null, nowMs: number): void {
  const previous = game
  const next = updateGame(game, sample, nowMs)
  game = next
  collectSoundEvents(previous, next, soundEvents)
  try {
    for (const sound of soundEvents) soundPlayer.play(sound)
  } catch (error) {
    console.warn('Could not play a game sound.', error)
  }
}

soundPlayer.onChange(updateSoundToggle)
updateSoundToggle()

function showStatus(message: string): void {
  if (status.textContent !== message) status.textContent = message
}

function updateTrackingStatus(): void {
  const messages = {
    ready: game.acquisitionStartedAt === null ? 'Raise one hand to begin.' : 'Hand found — hold steady…',
    practice: 'Practice — catch one egg to start the round.',
    countdown: 'Get ready…',
    play: 'Hand tracked — catch eggs, avoid bombs!',
    paused: 'Raise one hand to continue.',
    resuming: 'Hand found — resuming…',
    results: 'Round over.',
  }
  showStatus(messages[game.phase])
}

function stopSession(): void {
  sessionId += 1
  document.body.classList.remove('playing')
  sessionAbortController?.abort()
  sessionAbortController = null
  if (animationFrame !== null) cancelAnimationFrame(animationFrame)
  animationFrame = null

  try {
    tracker?.close()
  } catch (error) {
    console.warn('Could not close the hand tracker cleanly.', error)
  }
  tracker = null

  cameraStream?.getTracks().forEach((track) => track.stop())
  cameraStream = null
  video.pause()
  video.srcObject = null
  previewCanvas.hidden = true
  previewContext.clearRect(0, 0, previewCanvas.width, previewCanvas.height)
  applyStageLayout()
}

function failSession(id: number, message: string): void {
  if (id !== sessionId) return
  stopSession()
  game = resetGame(game)
  renderGame(context, game, renderOptions)
  showStatus(message)
  retryButton.hidden = false
}

function cameraErrorMessage(error: unknown): string {
  const name = typeof error === 'object' && error !== null && 'name' in error
    ? String(error.name)
    : ''

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera permission was denied. Allow camera access, then retry.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was found. Connect a camera, then retry.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The camera is unavailable or in use by another app. Check it, then retry.'
  }
  return 'Could not start the camera. Check camera access, then retry.'
}

function startRenderLoop(id: number): void {
  document.body.classList.add('playing')
  let lastVideoTime = -1
  let lastInferenceAt = Number.NEGATIVE_INFINITY
  let lastTimestamp = -1
  let lastPreviewAt = Number.NEGATIVE_INFINITY
  let latestLandmarks: Float32Array | null = null
  let latestLandmarkAt: number | null = null
  const palmScratch = { x: 0, y: 0 }

  const frame = (nowMs: number): void => {
    if (id !== sessionId || tracker === null) return
    if (debugEnabled) perfMonitor.recordFrame(nowMs)

    try {
      const result = tracker.poll()
      if (result !== null) {
        if (debugEnabled) perfMonitor.recordInference(result.durationMs)
        latestLandmarks = result.landmarks
        latestLandmarkAt = nowMs
        advanceGame(result.x, nowMs)
      } else {
        advanceGame(null, nowMs)
      }

      if (
        !tracker.busy &&
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        video.currentTime !== lastVideoTime &&
        nowMs - lastInferenceAt >= 50
      ) {
        const timestamp = Math.max(nowMs, lastTimestamp + 1)
        if (tracker.request(video, timestamp)) {
          lastVideoTime = video.currentTime
          lastInferenceAt = nowMs
          lastTimestamp = timestamp
        }
      }
    } catch (error) {
      console.error('Hand tracking inference failed.', error)
      failSession(id, 'Hand tracking stopped unexpectedly. Retry to restart the camera.')
      return
    }

    renderGame(context, game, renderOptions)
    updateTrackingStatus()

    updatePreviewVisibility()
    if (previewEnabled && shouldDrawPreview(nowMs, lastPreviewAt) && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      lastPreviewAt = nowMs
      const size = previewSize(video.videoWidth, video.videoHeight)
      if (size !== null) {
        if (previewCanvas.width !== size.width || previewCanvas.height !== size.height) {
          previewCanvas.width = size.width
          previewCanvas.height = size.height
        }
        const point = palmPoint(latestLandmarks, palmScratch)
        const ageMs = latestLandmarkAt === null ? Number.POSITIVE_INFINITY : nowMs - latestLandmarkAt
        const state = classifyHand(point?.x ?? null, ageMs)
        drawPreview(previewContext, video, latestLandmarks, state, size.width, size.height)
      }
    }

    if (debugEnabled) {
      perfCounts.eggs = game.eggs.length
      perfCounts.effects = game.effects.length
      perfCounts.audioVoices = soundPlayer.activeVoiceCount
      perfCounts.inferenceMode = tracker.mode === 'worker' ? 'Worker' : 'Main Thread'
      perfCounts.inferenceDelegate = tracker.delegate
      perfCounts.heapUsedBytes = readHeapUsage(
        performance as Performance & { memory?: { usedJSHeapSize?: number } },
      )
      const snapshot = perfMonitor.report(performance.now(), perfCounts)
      if (snapshot !== null) debugMetrics.textContent = formatPerfSnapshot(snapshot)
    }

    animationFrame = requestAnimationFrame(frame)
  }

  animationFrame = requestAnimationFrame(frame)
}

async function startSession(): Promise<void> {
  stopSession()
  const id = sessionId
  const abortController = new AbortController()
  sessionAbortController = abortController
  retryButton.hidden = true
  showStatus('Starting camera…')

  let loadingModel = false
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access is not available in this browser context.')
    }

    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
    if (id !== sessionId) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }
    cameraStream = stream

    const videoTrack = stream.getVideoTracks()[0]
    if (!videoTrack) throw new Error('The camera did not provide a video track.')
    videoTrack.addEventListener('ended', () => {
      failSession(id, 'Camera disconnected. Reconnect it, then retry.')
    }, { once: true })

    video.srcObject = stream
    await video.play()
    if (id !== sessionId) return

    showStatus('Loading local hand tracker…')
    loadingModel = true
    const loadedTracker = await createHandTracker(
      () => new Worker(new URL('./hand.worker.ts', import.meta.url), { type: 'module' }) as HandWorkerPort,
      abortController.signal,
    )
    loadingModel = false
    if (id !== sessionId) {
      loadedTracker.close()
      return
    }

    tracker = loadedTracker
    game = resetGame(game)
    startRenderLoop(id)
  } catch (error) {
    if (id !== sessionId) return
    const message = loadingModel
      ? 'Could not load the local hand-tracking model. Check the installed assets, then retry.'
      : cameraErrorMessage(error)
    failSession(id, message)
  }
}

retryButton.addEventListener('click', () => void startSession())
fullscreenToggle.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement === app) await document.exitFullscreen()
    else await app.requestFullscreen()
  } catch (error) {
    console.warn('Could not change fullscreen mode.', error)
    updateFullscreenToggle()
  }
})
debugCopy.addEventListener('click', async () => {
  const copied = await copyTextToClipboard(navigator.clipboard, debugMetrics.textContent ?? '')
  debugCopy.textContent = copied ? 'Copied!' : 'Copy failed'
  if (!copied) console.warn('Could not copy debug metrics to the clipboard.')
  if (copyFeedbackTimeout !== null) clearTimeout(copyFeedbackTimeout)
  copyFeedbackTimeout = window.setTimeout(() => {
    debugCopy.textContent = 'Copy'
    copyFeedbackTimeout = null
  }, 1_000)
})
document.addEventListener('keydown', (event) => {
  if (!isDebugToggleKey(event)) return
  debugEnabled = !debugEnabled
  debugOverlay.hidden = !debugEnabled
  if (debugEnabled) {
    perfMonitor.reset(performance.now())
    debugMetrics.textContent = 'Collecting performance metrics…'
  }
})
document.addEventListener('keydown', (event) => {
  if (!isPreviewToggleKey(event)) return
  previewEnabled = !previewEnabled
  updatePreviewVisibility()
})
soundToggle.addEventListener('click', () => {
  if (!soundPlayer.available) return
  if (soundPlayer.muted) soundPlayer.setMuted(false)
  else if (soundPlayer.unlocked) soundPlayer.setMuted(true)
  void soundPlayer.unlock()
})
document.addEventListener('pointerdown', (event) => {
  if (!soundToggle.contains(event.target as Node)) void soundPlayer.unlock()
})
document.addEventListener('keydown', () => {
  if (document.activeElement !== soundToggle) void soundPlayer.unlock()
})
window.addEventListener('pagehide', () => {
  stopSession()
  soundPlayer.close()
})

window.addEventListener('resize', applyStageLayout)
document.addEventListener('fullscreenchange', () => {
  updateFullscreenToggle()
  applyStageLayout()
})
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(applyStageLayout).observe(dock)

renderGame(context, game, renderOptions)
updateFullscreenToggle()
applyStageLayout()
void startSession()
