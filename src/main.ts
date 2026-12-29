import './style.css'
import { createSoundPlayer, type SoundId } from './platform/audio'
import { isThumbsUp } from './platform/gesture'
import { createHandTracker, fingertipPoint, type HandTracker, type HandWorkerPort } from './platform/hand'
import {
  copyTextToClipboard,
  createPerfMonitor,
  formatPerfSnapshot,
  isDebugToggleKey,
  readHeapUsage,
} from './platform/perf'
import {
  classifyFingertip,
  classifyHand,
  drawPreview,
  isPreviewToggleKey,
  palmPoint,
  previewSize,
  shouldDrawPreview,
} from './platform/preview'
import { computeStageLayout } from './platform/layout'
import { createPauseClock, focusTrapIndex, isSettingsCloseKey } from './platform/settings'
import type { HandInput } from './platform/mini-game'
import { selectGame } from './games'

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
const settingsToggle = document.querySelector<HTMLButtonElement>('#settings-toggle')!
const settingsPanel = document.querySelector<HTMLElement>('#settings-panel')!
const settingsClose = document.querySelector<HTMLButtonElement>('#settings-close')!
const soundSetting = document.querySelector<HTMLInputElement>('#sound-setting')!
const soundShortcutNote = document.querySelector<HTMLSpanElement>('#sound-shortcut-note')!
const previewSetting = document.querySelector<HTMLInputElement>('#preview-setting')!
const fullscreenSettingRow = document.querySelector<HTMLLabelElement>('#fullscreen-setting-row')!
const fullscreenSetting = document.querySelector<HTMLInputElement>('#fullscreen-setting')!
const performanceSetting = document.querySelector<HTMLInputElement>('#performance-setting')!
const debugOverlay = document.querySelector<HTMLDivElement>('#debug-overlay')!
const debugCopy = document.querySelector<HTMLButtonElement>('#debug-copy')!
const debugMetrics = document.querySelector<HTMLPreElement>('#debug-metrics')!
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
const renderOptions = { reducedMotion: motionPreference.matches }
const soundPlayer = createSoundPlayer()
const soundEvents: SoundId[] = []
const perfMonitor = createPerfMonitor()
const pauseClock = createPauseClock()
const selectedGame = selectGame(window.location.search)
const perfCounts = {
  objects: 0,
  objectLabel: selectedGame.objectLabel,
  effects: 0,
  audioVoices: 0,
  heapUsedBytes: null as number | null,
  inferenceMode: null as string | null,
  inferenceDelegate: null as string | null,
}

motionPreference.addEventListener('change', (event) => {
  renderOptions.reducedMotion = event.matches
})

let game: unknown = selectedGame.create()
let tracker: HandTracker | null = null
let cameraStream: MediaStream | null = null
let sessionAbortController: AbortController | null = null
let sessionId = 0
let animationFrame: number | null = null
let debugEnabled = false
let previewEnabled = true
let settingsOpen = false
let copyFeedbackTimeout: number | null = null

function applyStageLayout(): void {
  const layout = computeStageLayout(
    app.clientWidth,
    app.clientHeight,
    dock.offsetWidth,
    dock.offsetHeight,
    12,
    settingsToggle.offsetWidth,
    settingsToggle.offsetHeight,
  )
  stage.style.left = `${layout.x}px`
  stage.style.top = `${layout.y}px`
  stage.style.width = `${layout.width}px`
  stage.style.height = `${layout.height}px`
}

function syncSettings(): void {
  const fullscreenSupported = typeof app.requestFullscreen === 'function' && typeof document.exitFullscreen === 'function'
  const fullscreenActive = document.fullscreenElement === app

  settingsToggle.setAttribute('aria-expanded', String(settingsOpen))
  soundSetting.checked = !soundPlayer.muted
  soundSetting.disabled = !soundPlayer.available
  soundShortcutNote.textContent = !soundPlayer.available
    ? 'Unavailable'
    : soundPlayer.muted
      ? 'Muted'
      : soundPlayer.unlocked
        ? ''
        : 'Tap to enable'
  previewSetting.checked = previewEnabled
  fullscreenSettingRow.hidden = !fullscreenSupported
  fullscreenSetting.checked = fullscreenActive
  performanceSetting.checked = debugEnabled
}

function updatePreviewVisibility(): void {
  previewCanvas.hidden = !previewEnabled || cameraStream === null || video.videoWidth === 0 || video.videoHeight === 0
}

function setPreviewEnabled(enabled: boolean): void {
  previewEnabled = enabled
  updatePreviewVisibility()
  syncSettings()
}

function setDebugEnabled(enabled: boolean): void {
  if (debugEnabled === enabled) return
  debugEnabled = enabled
  debugOverlay.hidden = !debugEnabled
  if (debugEnabled) {
    perfMonitor.reset(performance.now())
    debugMetrics.textContent = 'Collecting performance metrics…'
  }
  syncSettings()
}

function getSettingsFocusables(): HTMLElement[] {
  return Array.from(settingsPanel.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'))
    .filter((element) => element.closest('[hidden]') === null)
}

function openSettings(): void {
  if (settingsOpen) return
  settingsOpen = true
  pauseClock.pause(performance.now())
  settingsPanel.hidden = false
  syncSettings()
  const initialFocus = soundSetting.disabled ? getSettingsFocusables()[0] : soundSetting
  initialFocus?.focus()
}

function closeSettings(restoreFocus = true): void {
  if (!settingsOpen) return
  settingsOpen = false
  settingsPanel.hidden = true
  pauseClock.resume(performance.now())
  game = selectedGame.resume?.(game) ?? game
  syncSettings()
  if (restoreFocus) settingsToggle.focus()
}

async function setFullscreen(enabled: boolean): Promise<void> {
  try {
    if (enabled && document.fullscreenElement !== app) await app.requestFullscreen()
    else if (!enabled && document.fullscreenElement === app) await document.exitFullscreen()
  } catch (error) {
    console.warn('Could not change fullscreen mode.', error)
  }
  syncSettings()
}

function advanceGame(input: HandInput | null, nowMs: number): void {
  const previous = game
  const next = selectedGame.update(game, input, nowMs)
  game = next
  selectedGame.collectSounds(previous, next, soundEvents)
  try {
    for (const sound of soundEvents) soundPlayer.play(sound)
  } catch (error) {
    console.warn('Could not play a game sound.', error)
  }
}

soundPlayer.onChange(syncSettings)
syncSettings()

function showStatus(message: string): void {
  if (status.textContent !== message) status.textContent = message
}

function updateTrackingStatus(): void {
  showStatus(selectedGame.statusText(game))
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
  game = selectedGame.reset(game)
  selectedGame.render(context, game, renderOptions)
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
  const fingertipScratch = { x: 0, y: 0 }
  const handInputScratch: HandInput = { palm: null, fingertip: null, thumbsUp: false }

  const frame = (nowMs: number): void => {
    if (id !== sessionId || tracker === null) return
    if (debugEnabled) perfMonitor.recordFrame(nowMs)

    try {
      const result = tracker.poll()
      if (result !== null) {
        if (debugEnabled) {
          perfMonitor.recordInference(result.durationMs)
          perfMonitor.recordHandResult(nowMs, result.landmarks !== null)
        }
        latestLandmarks = result.landmarks
        latestLandmarkAt = nowMs
        handInputScratch.palm = result.x
        handInputScratch.fingertip = fingertipPoint(result.landmarks, fingertipScratch)
        handInputScratch.thumbsUp = isThumbsUp(result.landmarks)
      }
      if (!settingsOpen) {
        advanceGame(
          result === null ? null : handInputScratch,
          pauseClock.now(nowMs),
        )
      }

      if (
        !tracker.busy &&
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        video.currentTime !== lastVideoTime &&
        nowMs - lastInferenceAt >= 50
      ) {
        const timestamp = Math.max(nowMs, lastTimestamp + 1)
        if (tracker.request(video, timestamp)) {
          if (debugEnabled) perfMonitor.recordRequest(nowMs)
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

    selectedGame.render(context, game, renderOptions)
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
        const point = selectedGame.control === 'palm'
          ? palmPoint(latestLandmarks, palmScratch)
          : fingertipPoint(latestLandmarks, fingertipScratch)
        const ageMs = latestLandmarkAt === null ? Number.POSITIVE_INFINITY : nowMs - latestLandmarkAt
        const state = selectedGame.control === 'palm'
          ? classifyHand(point?.x ?? null, ageMs)
          : classifyFingertip(point, ageMs)
        drawPreview(previewContext, video, latestLandmarks, state, size.width, size.height, selectedGame.control)
      }
    }

    if (debugEnabled) {
      perfCounts.objects = selectedGame.countObjects(game)
      perfCounts.effects = selectedGame.countEffects(game)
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
      () => new Worker(new URL('./platform/hand.worker.ts', import.meta.url), { type: 'module' }) as HandWorkerPort,
      abortController.signal,
    )
    loadingModel = false
    if (id !== sessionId) {
      loadedTracker.close()
      return
    }

    tracker = loadedTracker
    game = selectedGame.reset(game)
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
settingsToggle.addEventListener('click', () => {
  if (settingsOpen) closeSettings()
  else openSettings()
})
settingsClose.addEventListener('click', () => closeSettings())
settingsPanel.addEventListener('change', (event) => {
  const target = event.target
  if (target === soundSetting) {
    if (!soundPlayer.available) return
    soundPlayer.setMuted(!soundSetting.checked)
    if (soundSetting.checked) void soundPlayer.unlock()
  } else if (target === previewSetting) {
    setPreviewEnabled(previewSetting.checked)
  } else if (target === fullscreenSetting) {
    void setFullscreen(fullscreenSetting.checked)
  } else if (target === performanceSetting) {
    setDebugEnabled(performanceSetting.checked)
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
  if (settingsOpen && isSettingsCloseKey(event)) {
    event.preventDefault()
    closeSettings()
    return
  }

  if (settingsOpen && event.key === 'Tab') {
    const focusables = getSettingsFocusables()
    const current = focusables.indexOf(document.activeElement as HTMLElement)
    const wrapped = focusTrapIndex(current, focusables.length, event.shiftKey)
    if (wrapped !== null) {
      event.preventDefault()
      focusables[wrapped]?.focus()
    }
  }

  if (isDebugToggleKey(event)) setDebugEnabled(!debugEnabled)
  if (isPreviewToggleKey(event)) setPreviewEnabled(!previewEnabled)
})
document.addEventListener('pointerdown', (event) => {
  if (settingsOpen && !settingsPanel.contains(event.target as Node) && !settingsToggle.contains(event.target as Node)) {
    closeSettings()
  }
  void soundPlayer.unlock()
})
document.addEventListener('keydown', () => {
  if (document.activeElement !== soundSetting) void soundPlayer.unlock()
})
window.addEventListener('pagehide', () => {
  stopSession()
  soundPlayer.close()
})

window.addEventListener('resize', applyStageLayout)
document.addEventListener('fullscreenchange', () => {
  syncSettings()
  applyStageLayout()
})
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(applyStageLayout).observe(dock)

selectedGame.render(context, game, renderOptions)
syncSettings()
applyStageLayout()
void startSession()
