import { afterEach, describe, expect, it, vi } from 'vitest'
import { haptic } from '../src/haptics'
import { alertGetOff } from '../src/trip'

const motion = (reduce: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: reduce }))

afterEach(() => vi.unstubAllGlobals())

describe('haptic', () => {
  it('vibrates 10 ms', () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { vibrate })
    motion(false)
    haptic()
    expect(vibrate.mock.calls).toEqual([[10]])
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

  it('leaves the get-off alert buzzing under reduced motion: it is a safety alert (SPEC feature 7)', () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { vibrate })
    motion(true)
    alertGetOff('Get off', 'Next stop')
    expect(vibrate).toHaveBeenCalledWith([200, 100, 200])
  })
})
