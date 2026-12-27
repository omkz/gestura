import { describe, expect, it } from 'vitest'
import {
  BASKET_OPENING_HALF_WIDTH,
  BASKET_WIDTH,
  BREAK_Y,
  WORLD_WIDTH,
  basketCenterFromUnit,
  createGame,
  eggY,
  resetGame,
  updateGame,
  type GameState,
} from './game'
import type { DropPattern } from './pattern'

function acquireTracking(unitX: number, pattern?: DropPattern): GameState {
  let game = createGame(pattern)
  for (let time = 0; time <= 300; time += 50) {
    game = updateGame(game, unitX, time)
  }
  return game
}

function oneDrop(fallMs = 100, unitX = 0.5): DropPattern {
  return { cycleMs: 5_000, drops: [{ atMs: 0, unitX, fallMs }] }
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

describe('falling eggs', () => {
  it('catches an egg when it crosses the basket opening', () => {
    let game = acquireTracking(0.5, oneDrop())

    game = updateGame(game, 0.5, 400)

    expect(game.eggs).toHaveLength(0)
    expect(game.effects.map((effect) => effect.type)).toContain('catch')
  })

  it('breaks and removes an egg that misses the basket', () => {
    let game = acquireTracking(0, oneDrop(100, 1))

    game = updateGame(game, 0, 400)

    expect(game.eggs).toHaveLength(0)
    expect(game.effects).toContainEqual(expect.objectContaining({ type: 'break', y: BREAK_Y }))
  })

  it('catches a fast egg even when one step passes both the rim and ground', () => {
    let game = acquireTracking(0.5, oneDrop(20))

    game = updateGame(game, 0.5, 400)

    expect(game.eggs).toHaveLength(0)
    expect(game.effects.map((effect) => effect.type)).toContain('catch')
    expect(game.effects.map((effect) => effect.type)).not.toContain('break')
  })

  it('uses the basket position interpolated at the crossing during a fast sweep', () => {
    const eggX = 540
    const eggUnitX = (eggX - BASKET_WIDTH / 2) / (WORLD_WIDTH - BASKET_WIDTH)
    let game = acquireTracking(0.5, oneDrop(100, eggUnitX))

    game = updateGame(game, 1, 400)

    expect(game.basketCenterX - eggX).toBeGreaterThan(BASKET_OPENING_HALF_WIDTH)
    expect(game.effects.map((effect) => effect.type)).toContain('catch')
  })

  it('produces the same simulation result at different frame intervals', () => {
    const pattern: DropPattern = {
      cycleMs: 2_000,
      drops: [
        { atMs: 0, unitX: 0.5, fallMs: 1_000 },
        { atMs: 500, unitX: 0.5, fallMs: 1_000 },
      ],
    }
    const simulate = (stepMs: number): GameState => {
      let game = acquireTracking(0.5, pattern)
      for (let time = 300 + stepMs; time <= 1_300; time += stepMs) {
        game = updateGame(game, 0.5, time)
      }
      return game
    }
    const fine = simulate(20)
    const coarse = simulate(50)

    expect(fine.playClockMs).toBe(coarse.playClockMs)
    expect(fine.eggs.map((egg) => [egg.id, eggY(egg, fine.playClockMs)])).toEqual(
      coarse.eggs.map((egg) => [egg.id, eggY(egg, coarse.playClockMs)]),
    )
    expect(fine.effects).toEqual(coarse.effects)
  })

  it('freezes egg motion when tracking is lost and clears eggs on reset', () => {
    let game = acquireTracking(0.5, oneDrop(1_000))
    game = updateGame(game, 0.5, 400)
    const clockBeforeLoss = game.playClockMs
    const eggYBeforeLoss = eggY(game.eggs[0]!, game.playClockMs)

    game = updateGame(game, null, 650)

    expect(game.trackingStatus).toBe('lost')
    expect(game.playClockMs).toBe(clockBeforeLoss)
    expect(eggY(game.eggs[0]!, game.playClockMs)).toBe(eggYBeforeLoss)

    game = resetGame(game)
    expect(game.eggs).toHaveLength(0)
    expect(game.effects).toHaveLength(0)
    expect(game.playClockMs).toBe(0)
  })
})