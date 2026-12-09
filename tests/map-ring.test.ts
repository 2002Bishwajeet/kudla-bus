import { afterEach, describe, expect, it, vi } from 'vitest'
import { meRing } from '../src/map/ring'
import { ME_PX } from '../src/map/style'

afterEach(() => vi.unstubAllGlobals())

function page(visibilityState: 'visible' | 'hidden') {
  const classes = new Set<string>()
  const listeners = new Map<string, () => void>()
  const doc = {
    visibilityState,
    createElement: () => ({
      style: {} as Record<string, string>,
      classList: { toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) },
    }),
    addEventListener: (type: string, f: () => void) => listeners.set(type, f),
    removeEventListener: (type: string) => listeners.delete(type),
  }
  vi.stubGlobal('document', doc)
  return { doc, classes, listeners }
}

describe('meRing: the you-are-here breathing ring', () => {
  it('is a ring the size of the dot', () => {
    page('visible')
    const { el } = meRing()
    expect(el.className).toBe('me-ring')
    expect(el.style.width).toBe(`${ME_PX}px`)
    expect(el.style.height).toBe(`${ME_PX}px`)
  })

  it('pauses while the page is hidden and resumes when it is shown', () => {
    const { doc, classes, listeners } = page('hidden')
    meRing()
    expect(classes.has('paused')).toBe(true)
    doc.visibilityState = 'visible'
    listeners.get('visibilitychange')!()
    expect(classes.has('paused')).toBe(false)
  })

  it('stops listening once stopped', () => {
    const { listeners } = page('visible')
    meRing().stop()
    expect(listeners.has('visibilitychange')).toBe(false)
  })
})
