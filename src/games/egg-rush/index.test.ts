import { describe, expect, it } from 'vitest'
import { eggRush } from './index'

describe('Egg Rush mini-game adapter', () => {
  it('exposes Egg Rush state, status, and object counts through the game interface', () => {
    const game = eggRush.create()

    expect(game.phase).toBe('ready')
    expect(eggRush.statusText(game)).toBe('Thumbs up to start!')
    expect(eggRush.countObjects(game)).toBe(0)
    expect(eggRush.countEffects(game)).toBe(0)

    const next = eggRush.update(game, 0.5, 0, false)
    expect(next.phase).toBe('ready')
    expect(eggRush.countObjects(next)).toBe(next.eggs.length)
    expect(eggRush.countEffects(next)).toBe(next.effects.length)
  })
})