import { describe, expect, it } from 'vitest'
import { createGame, type GameEffect, type GameState } from './game'
import {
  GOLDEN_PARTICLES,
  MAX_PARTICLES,
  goldenParticle,
  scorePop,
  timerPulse,
  type ParticlePoint,
} from './render'

function catchEffect(kind: GameEffect['kind'], points: number, atMs = 0): GameEffect {
  return {
    type: 'catch',
    x: 120,
    y: 360,
    atMs,
    basketCenterX: 120,
    points,
    kind,
  }
}

function stateWithEffect(effect: GameEffect, effectClockMs = 100): GameState {
  return { ...createGame(), effectClockMs, effects: [effect] }
}

function particle(): ParticlePoint {
  return { x: 0, y: 0, radius: 0, alpha: 0 }
}

describe('render feedback helpers', () => {
  it('keeps golden particle positions deterministic and within the fixed particle budget', () => {
    const effect = catchEffect('golden', 30, 200)
    const first = particle()
    const repeated = particle()

    goldenParticle(effect, 3, 250, first)
    goldenParticle(effect, 3, 250, repeated)

    expect(repeated).toEqual(first)
    expect(GOLDEN_PARTICLES).toBeLessThanOrEqual(MAX_PARTICLES)
  })

  it('keeps golden particles stationary when reduced motion is enabled', () => {
    const effect = catchEffect('golden', 30)
    const atStart = particle()
    const later = particle()

    goldenParticle(effect, 5, 0, atStart, true)
    goldenParticle(effect, 5, 500, later, true)

    expect(later.x).toBe(atStart.x)
    expect(later.y).toBe(atStart.y)
    expect(later.alpha).toBe(0.65)
  })

  it('pulses the timer only during the last ten seconds and suppresses scale motion when requested', () => {
    expect(timerPulse(10_001)).toEqual({ scale: 1, urgent: false })
    expect(timerPulse(10_000).urgent).toBe(true)
    expect(timerPulse(9_937.5).scale).toBeGreaterThan(1.03)

    const reduced = timerPulse(5_000, true)
    expect(reduced.urgent).toBe(true)
    expect(reduced.scale).toBe(1)
    expect(timerPulse(0).urgent).toBe(false)
  })

  it('pops and tints the score for recent scoring catches, but not with reduced motion', () => {
    const positive = scorePop(stateWithEffect(catchEffect('golden', 30), 100))
    expect(positive.scale).toBeGreaterThan(1)
    expect(positive.color).toBe('#a86d13')

    const negativeState = stateWithEffect(catchEffect('bomb', -10), 100)
    const negative = scorePop(negativeState, true)
    expect(negative.scale).toBe(1)
    expect(negative.color).toBe('#b93832')

    expect(scorePop(createGame()).color).toBeNull()
    expect(scorePop(stateWithEffect(catchEffect('normal', 10), 400)).scale).toBe(1)
  })
})