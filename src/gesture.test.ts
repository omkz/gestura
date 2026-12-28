import { describe, expect, it } from 'vitest'
import { isThumbsUp } from './gesture'

function thumbsUp(rotation = 0, mirror = false): Float32Array {
  const points = [
    [0.5, 0.9], [0.4, 0.78], [0.34, 0.68], [0.29, 0.49], [0.25, 0.3],
    [0.32, 0.67], [0.27, 0.51], [0.31, 0.57], [0.32, 0.6],
    [0.45, 0.62], [0.4, 0.47], [0.45, 0.54], [0.45, 0.58],
    [0.53, 0.62], [0.59, 0.48], [0.54, 0.55], [0.53, 0.59],
    [0.61, 0.67], [0.68, 0.54], [0.62, 0.61], [0.6, 0.64],
  ]
  const cosine = Math.cos(rotation)
  const sine = Math.sin(rotation)
  const coordinates = new Float32Array(points.length * 2)
  for (let index = 0; index < points.length; index += 1) {
    const [x, y] = points[index]!
    const relativeX = x - 0.5
    const relativeY = y - 0.9
    coordinates[index * 2] = 0.5 + (mirror ? -1 : 1) * (relativeX * cosine - relativeY * sine)
    coordinates[index * 2 + 1] = 0.9 + relativeX * sine + relativeY * cosine
  }
  return coordinates
}

describe('isThumbsUp', () => {
  it('recognizes either hand and tolerates moderate rotation', () => {
    expect(isThumbsUp(thumbsUp())).toBe(true)
    expect(isThumbsUp(thumbsUp(0, true))).toBe(true)
    expect(isThumbsUp(thumbsUp(Math.PI / 6))).toBe(true)
    expect(isThumbsUp(thumbsUp(70 * Math.PI / 180))).toBe(false)
  })

  it('rejects invalid and non-thumbs-up landmarks', () => {
    expect(isThumbsUp(null)).toBe(false)
    expect(isThumbsUp(new Float32Array(20))).toBe(false)

    const invalid = thumbsUp()
    invalid[3] = Number.NaN
    expect(isThumbsUp(invalid)).toBe(false)

    const openPalm = thumbsUp()
    for (const [tip, x] of [[8, 0.2], [12, 0.35], [16, 0.55], [20, 0.72]]) {
      openPalm[tip * 2] = x
      openPalm[tip * 2 + 1] = 0.35
    }
    expect(isThumbsUp(openPalm)).toBe(false)

    const fist = thumbsUp()
    fist[8] = fist[0]
    fist[9] = fist[1]
    expect(isThumbsUp(fist)).toBe(false)

    const pointingIndex = thumbsUp()
    pointingIndex[16] = 0.3
    pointingIndex[17] = 0.22
    expect(isThumbsUp(pointingIndex)).toBe(false)

    const thumbsDown = thumbsUp()
    for (let index = 0; index < 5; index += 1) {
      thumbsDown[index * 2 + 1] = 0.9 - (thumbsDown[index * 2 + 1]! - 0.9)
    }
    expect(isThumbsUp(thumbsDown)).toBe(false)
  })
})