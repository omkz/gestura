import './style.css'
import { createGame, resetGame, updateGame } from './game'
import { createHandTracker, type HandTracker } from './hand'
import { renderGame } from './render'

const canvas = document.querySelector<HTMLCanvasElement>('#playfield')!
const context = canvas.getContext('2d')!
const video = document.querySelector<HTMLVideoElement>('#camera-video')!
const status = document.querySelector<HTMLParagraphElement>('#status')!
const retryButton = document.querySelector<HTMLButtonElement>('#retry')!
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
const renderOptions = { reducedMotion: motionPreference.matches }

motionPreference.addEventListener('change', (event) => {
  renderOptions.reducedMotion = event.matches
})

let game = createGame()
let tracker: HandTracker | null = null
let cameraStream: MediaStream | null = null
let sessionId = 0
let animationFrame: number | null = null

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
  let lastVideoTime = -1
  let lastInferenceAt = Number.NEGATIVE_INFINITY
  let lastTimestamp = -1

  const frame = (nowMs: number): void => {
    if (id !== sessionId || tracker === null) return

    if (
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.currentTime !== lastVideoTime &&
      nowMs - lastInferenceAt >= 50
    ) {
      lastVideoTime = video.currentTime
      lastInferenceAt = nowMs
      const timestamp = Math.max(nowMs, lastTimestamp + 1)
      lastTimestamp = timestamp

      try {
        game = updateGame(game, tracker.detect(video, timestamp), nowMs)
      } catch (error) {
        console.error('Hand tracking inference failed.', error)
        failSession(id, 'Hand tracking stopped unexpectedly. Retry to restart the camera.')
        return
      }
    } else {
      game = updateGame(game, null, nowMs)
    }

    renderGame(context, game, renderOptions)
    updateTrackingStatus()
    animationFrame = requestAnimationFrame(frame)
  }

  animationFrame = requestAnimationFrame(frame)
}

async function startSession(): Promise<void> {
  stopSession()
  const id = sessionId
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
    const loadedTracker = await createHandTracker()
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
window.addEventListener('pagehide', stopSession)

renderGame(context, game, renderOptions)
void startSession()
