import { afterEach, describe, expect, it, vi } from 'vitest'
import { trackMorph } from '../src/ui/morph'

afterEach(() => vi.unstubAllGlobals())

function el() {
  const attrs = new Map<string, string>()
  return {
    attrs,
    setAttribute: (a: string, v: string) => void attrs.set(a, v),
    removeAttribute: (a: string) => void attrs.delete(a),
  }
}

type El = ReturnType<typeof el>

function page(hash = '#/routes') {
  let onClick: ((e: object) => void) | undefined
  const marks: El[] = []
  vi.stubGlobal('location', { hash })
  vi.stubGlobal('addEventListener', (type: string, f: typeof onClick) => type === 'click' && (onClick = f))
  vi.stubGlobal('removeEventListener', vi.fn())
  vi.stubGlobal('document', { querySelector: () => marks.find((m) => m.attrs.has('data-morph')) ?? null })
  const tap = (link: unknown, e: object = {}) =>
    onClick!({ button: 0, target: { closest: (s: string) => (s === 'a[href^="#/"]' ? link : null) }, ...e })
  const link = (to: string, { plate, card }: { plate?: El; card?: El }) => {
    for (const m of [plate, card]) if (m) marks.push(m)
    return {
      hash: to,
      matches: (s: string) => (s === '[href^="#/route/"]' ? to.startsWith('#/route/') : s === '.card-link' && !!card),
      querySelector: (s: string) => (s === '.plate' ? plate ?? null : null),
      closest: (s: string) => (s === '.card' ? card ?? null : null),
    }
  }
  return { tap, link }
}

describe('trackMorph (#245 container transform)', () => {
  it('names only the plate of the route link that was tapped', () => {
    const { tap, link } = page()
    trackMorph()
    const first = el()
    const second = el()
    tap(link('#/route/1', { plate: first }))
    expect(first.attrs.get('data-morph')).toBe('plate')
    tap(link('#/route/2', { plate: second }))
    expect(first.attrs.has('data-morph')).toBe(false)
    expect(second.attrs.get('data-morph')).toBe('plate')
  })

  it('names the card a card link opens (#268)', () => {
    const { tap, link } = page('#/nearby')
    trackMorph()
    const card = el()
    tap(link('#/plan?to=stop:a', { card }))
    expect(card.attrs.get('data-morph')).toBe('card')
  })

  it('leaves taps outside a route or card link alone', () => {
    const { tap, link } = page()
    trackMorph()
    expect(() => tap(null)).not.toThrow()
    expect(() => tap(link('#/settings', {}))).not.toThrow()
  })

  it('marks nothing when the tap opens a new tab or stays on the same hash (#268)', () => {
    const { tap, link } = page('#/route/1')
    trackMorph()
    const plate = el()
    const to = link('#/route/2', { plate })
    for (const e of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
      tap(to, e)
      expect(plate.attrs.has('data-morph'), JSON.stringify(e)).toBe(false)
    }
    tap(link('#/route/1', { plate }))
    expect(plate.attrs.has('data-morph')).toBe(false)
  })
})
