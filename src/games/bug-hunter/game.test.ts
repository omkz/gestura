import { describe, expect, it } from 'vitest'
import { crosshairFromFingertip, createGame, updateGame, type GameState } from './game'
import type { HandInput } from '../../platform/mini-game'

const handInput = (x: number, y: number, thumbsUp = false): HandInput => ({
  palm: null,
  fingertip: { x, y },
  thumbsUp,
})

function acquireTracking(): GameState {
  let game = createGame()
  for (let nowMs = 0; nowMs <= 300; nowMs += 50) {
    game = updateGame(game, handInput(0.5, 0.5), nowMs)
  }
  return game
}

function startPractice(): GameState {
  let game = createGame()
  for (let nowMs = 0; nowMs <= 500; nowMs += 50) {
    game = updateGame(game, handInput(0.7, 0.5, true), nowMs)
  }
  return game
}

describe('crosshairFromFingertip', () => {
  it('maps all four active-area corners and the center to the playfield', () => {
    expect(crosshairFromFingertip({ x: 0.1, y: 0.1 })).toEqual({ x: 640, y: 0 })
    expect(crosshairFromFingertip({ x: 0.9, y: 0.1 })).toEqual({ x: 0, y: 0 })
    expect(crosshairFromFingertip({ x: 0.1, y: 0.9 })).toEqual({ x: 640, y: 480 })
    expect(crosshairFromFingertip({ x: 0.9, y: 0.9 })).toEqual({ x: 0, y: 480 })
    expect(crosshairFromFingertip({ x: 0.5, y: 0.5 })).toEqual({ x: 320, y: 240 })
  })

  it('clamps points beyond and within the inactive camera margins', () => {
    expect(crosshairFromFingertip({ x: -0.5, y: -0.5 })).toEqual({ x: 640, y: 0 })
    expect(crosshairFromFingertip({ x: 1.5, y: 1.5 })).toEqual({ x: 0, y: 480 })
    expect(crosshairFromFingertip({ x: 0.05, y: 0.95 })).toEqual({ x: 640, y: 480 })
    expect(crosshairFromFingertip({ x: 0.95, y: 0.05 })).toEqual({ x: 0, y: 0 })
  })

  it('mirrors horizontal movement exactly once and rejects non-finite points', () => {
    const leftward = crosshairFromFingertip({ x: 0.25, y: 0.5 })
    const rightward = crosshairFromFingertip({ x: 0.75, y: 0.5 })

    expect(leftward?.x).toBe(520)
    expect(rightward?.x).toBeCloseTo(120)
    expect(leftward?.x).toBeGreaterThan(rightward?.x ?? 0)
    expect(crosshairFromFingertip({ x: Number.NaN, y: 0.5 })).toBeNull()
    expect(crosshairFromFingertip({ x: 0.5, y: Number.POSITIVE_INFINITY })).toBeNull()
  })
})

describe('Bug Hunter tracking and activation', () => {
  it('starts practice after a tracked thumbs-up hold', () => {
    const game = startPractice()

    expect(game.phase).toBe('practice')
    expect(game.trackingStatus).toBe('tracking')
    expect(game.crosshair?.x).toBeCloseTo(160)
    expect(game.crosshair?.y).toBe(240)
  })

  it('moves the crosshair only for fresh samples and keeps it between results', () => {
    let game = acquireTracking()
    expect(game.crosshair).toEqual({ x: 320, y: 240 })

    game = updateGame(game, null, 350)
    expect(game.crosshair).toEqual({ x: 320, y: 240 })

    game = updateGame(game, handInput(0.7, 0.5), 400)
    expect(game.crosshair?.x).toBeCloseTo(160)
    expect(game.crosshair?.y).toBe(240)
  })

  it('returns to ready and clears the crosshair when tracking is lost in practice', () => {
    let game = startPractice()
    game = updateGame(game, null, 749)
    expect(game.phase).toBe('practice')

    game = updateGame(game, null, 750)

    expect(game.phase).toBe('ready')
    expect(game.trackingStatus).toBe('lost')
    expect(game.crosshair).toBeNull()
  })
})