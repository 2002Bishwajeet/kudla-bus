import { afterEach, describe, expect, it, vi } from 'vitest'
import { haptic } from '../src/haptics'

const motion = (reduce: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: reduce }))

afterEach(() => vi.unstubAllGlobals())

describe('haptic', () => {
  it('vibrates 10 ms by default, or the pattern it is given', () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { vibrate })
    motion(false)
    haptic()
    haptic([200, 100, 200])
    expect(vibrate.mock.calls).toEqual([[10], [[200, 100, 200]]])
  })

  it('does nothing under reduced motion', () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { vibrate })
    motion(true)
    haptic()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('does nothing where vibrate is missing (iOS Safari)', () => {
    vi.stubGlobal('navigator', {})
    motion(false)
    expect(() => haptic()).not.toThrow()
  })
})
