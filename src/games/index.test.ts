import { describe, expect, it } from 'vitest'
import { bugHunter } from './bug-hunter'
import { eggRush } from './egg-rush'
import { selectGame } from './index'

describe('selectGame', () => {
  it('selects Bug Hunter only for its query parameter and keeps Egg Rush as default', () => {
    expect(selectGame('?game=bug-hunter')).toBe(bugHunter)
    expect(selectGame('')).toBe(eggRush)
    expect(selectGame('?game=egg-rush')).toBe(eggRush)
    expect(selectGame('?game=unknown')).toBe(eggRush)
  })
})