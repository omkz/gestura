import moduleWasmLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import moduleWasmBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import {
  inferImageFrame,
  hasWebGL2,
  loadHandLandmarker,
  loadPreferredLandmarker,
  type HandLandmarkerLike,
  type HandWorkerRequest,
  type HandWorkerResponse,
} from './hand'

interface WorkerScope {
  onmessage: ((event: MessageEvent<HandWorkerRequest>) => void) | null
  postMessage(message: HandWorkerResponse, transfer?: Transferable[]): void
  import(url: string): Promise<{ default?: unknown }>
  ModuleFactory?: unknown
}

const workerScope = self as unknown as WorkerScope
workerScope.import = async (url) => {
  const module = await import(/* @vite-ignore */ url)
  workerScope.ModuleFactory = module.default
  return module
}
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
      const loaded = await loadPreferredLandmarker(
        (delegate) => loadHandLandmarker(true, wasmFileset, delegate),
        hasWebGL2(),
      )
      landmarker = loaded.landmarker
      workerScope.postMessage({ type: 'ready', delegate: loaded.delegate })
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
    const response: HandWorkerResponse = {
      type: 'result',
      id,
      x: result.x,
      durationMs: result.durationMs,
      landmarks: result.landmarks,
    }
    workerScope.postMessage(response, result.landmarks ? [result.landmarks.buffer] : [])
  } catch (error) {
    workerScope.postMessage({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
  }
}