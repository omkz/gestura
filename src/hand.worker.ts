import moduleWasmLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import moduleWasmBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import {
  inferImageFrame,
  loadHandLandmarker,
  type HandLandmarkerLike,
  type HandWorkerRequest,
  type HandWorkerResponse,
} from './hand'

interface WorkerScope {
  onmessage: ((event: MessageEvent<HandWorkerRequest>) => void) | null
  postMessage(message: HandWorkerResponse): void
}

const workerScope = self as unknown as WorkerScope
const wasmFileset = {
  wasmLoaderPath: new URL(moduleWasmLoaderUrl, self.location.href).href,
  wasmBinaryPath: new URL(moduleWasmBinaryUrl, self.location.href).href,
}
let landmarker: HandLandmarkerLike | null = null
let initializing = false

workerScope.onmessage = async ({ data }): Promise<void> => {
  if (data.type === 'init') {
    if (initializing || landmarker !== null) return
    initializing = true
    try {
      landmarker = await loadHandLandmarker(true, wasmFileset)
      workerScope.postMessage({ type: 'ready' })
    } catch (error) {
      landmarker?.close()
      landmarker = null
      workerScope.postMessage({ type: 'init-error', message: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  const { id, frame, timestampMs } = data
  if (landmarker === null) {
    frame.close()
    workerScope.postMessage({ type: 'error', id, message: 'Hand tracking worker is not initialized.' })
    return
  }

  try {
    const result = inferImageFrame(landmarker, frame, timestampMs)
    workerScope.postMessage({ type: 'result', id, x: result.x, durationMs: result.durationMs })
  } catch (error) {
    workerScope.postMessage({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
  }
}