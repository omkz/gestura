import { describe, expect, it } from 'vitest'
import { basketCenterFromUnit, createGame, resetGame, updateGame } from './game'

function acquireTracking(unitX: number): ReturnType<typeof createGame> {
  let game = createGame()
  for (let time = 0; time <= 300; time += 50) {
    game = updateGame(game, unitX, time)
  }
  return game
}

describe('basketCenterFromUnit', () => {
  it('keeps the basket fully inside the world at either edge', () => {
    const left = basketCenterFromUnit(0)
    const right = basketCenterFromUnit(1)

    expect(left).toBeGreaterThanOrEqual(0)
    expect(right).toBeLessThanOrEqual(640)
    expect(left).toBeGreaterThan(0)
    expect(right).toBeLessThan(640)
  })

  it('centers the basket for a midpoint input', () => {
    expect(basketCenterFromUnit(0.5)).toBe(320)
  })
})

describe('tracking state', () => {
  it('requires 300 ms of continuous detection to acquire tracking', () => {
    let game = createGame()
    for (let time = 0; time <= 250; time += 50) {
      game = updateGame(game, 0.75, time)
    }
    expect(game.trackingStatus).toBe('searching')

    game = updateGame(game, 0.75, 299)
    expect(game.trackingStatus).toBe('searching')
    game = updateGame(game, 0.75, 300)
    expect(game.trackingStatus).toBe('tracking')
    expect(game.basketCenterX).toBe(basketCenterFromUnit(0.75))
  })

  it('marks tracking lost after 250 ms without a sample and holds the basket', () => {
    let game = acquireTracking(0.25)
    const heldCenter = game.basketCenterX

    game = updateGame(game, null, 549)
    expect(game.trackingStatus).toBe('tracking')
    game = updateGame(game, null, 550)
    expect(game.trackingStatus).toBe('lost')
    expect(game.basketCenterX).toBe(heldCenter)
  })

  it('restarts acquisition when a sample returns after the loss threshold', () => {
    let game = acquireTracking(0.25)
    const heldCenter = game.basketCenterX

    game = updateGame(game, 0.75, 550)
    expect(game.trackingStatus).toBe('searching')
    expect(game.basketCenterX).toBe(heldCenter)
    for (let time = 600; time <= 800; time += 50) {
      game = updateGame(game, 0.75, time)
    }
    game = updateGame(game, 0.75, 849)
    expect(game.trackingStatus).toBe('searching')
    game = updateGame(game, 0.75, 850)
    expect(game.trackingStatus).toBe('tracking')
    expect(game.basketCenterX).toBe(basketCenterFromUnit(0.75))
  })

  it('resets tracking and recent samples', () => {
    let game = acquireTracking(0.9)

    game = resetGame(game)

    expect(game.trackingStatus).toBe('searching')
    expect(game.basketCenterX).toBe(320)
    expect(updateGame(game, null, 1000).trackingStatus).toBe('searching')
  })
})