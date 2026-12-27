import { describe, expect, it } from 'vitest'
import { mirrorToUnit, palmX } from './hand'

describe('palmX', () => {
  it('averages the wrist and four knuckle x coordinates', () => {
    const landmarks = Array.from({ length: 21 }, (_, x) => ({ x }))

    expect(palmX(landmarks)).toBe((0 + 5 + 9 + 13 + 17) / 5)
  })

  it('returns null when the required landmarks are missing or invalid', () => {
    expect(palmX([{ x: 0 }])).toBeNull()
    expect(palmX(Array.from({ length: 21 }, () => ({ x: Number.NaN })))).toBeNull()
  })
})

describe('mirrorToUnit', () => {
  it('mirrors the configured camera range to unit coordinates', () => {
    expect(mirrorToUnit(0.8)).toBe(0)
    expect(mirrorToUnit(0.5)).toBeCloseTo(0.5)
    expect(mirrorToUnit(0.2)).toBe(1)
  })

  it('clamps coordinates outside the configured range', () => {
    expect(mirrorToUnit(1)).toBe(0)
    expect(mirrorToUnit(0)).toBe(1)
  })
})