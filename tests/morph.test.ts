import { afterEach, describe, expect, it, vi } from 'vitest'
import { trackMorph } from '../src/ui/morph'

afterEach(() => vi.unstubAllGlobals())

function plate() {
  const attrs = new Set<string>()
  return {
    attrs,
    setAttribute: (a: string) => void attrs.add(a),
    removeAttribute: (a: string) => void attrs.delete(a),
  }
}

function page() {
  let onClick: ((e: { target: unknown }) => void) | undefined
  const marked: ReturnType<typeof plate>[] = []
  vi.stubGlobal('addEventListener', (type: string, f: typeof onClick) => type === 'click' && (onClick = f))
  vi.stubGlobal('removeEventListener', vi.fn())
  vi.stubGlobal('document', { querySelector: () => marked.find((p) => p.attrs.has('data-morph')) ?? null })
  const tap = (link: unknown) => onClick!({ target: { closest: (s: string) => (s === 'a[href^="#/route/"]' ? link : null) } })
  const routeLink = (p: ReturnType<typeof plate>) => {
    marked.push(p)
    return { querySelector: (s: string) => (s === '.plate' ? p : null) }
  }
  return { tap, routeLink }
}

describe('trackMorph (#245 container transform)', () => {
  it('names only the plate of the route link that was tapped', () => {
    const { tap, routeLink } = page()
    trackMorph()
    const first = plate()
    const second = plate()
    tap(routeLink(first))
    expect(first.attrs.has('data-morph')).toBe(true)
    tap(routeLink(second))
    expect(first.attrs.has('data-morph')).toBe(false)
    expect(second.attrs.has('data-morph')).toBe(true)
  })

  it('leaves taps outside a route link alone', () => {
    const { tap } = page()
    trackMorph()
    expect(() => tap(null)).not.toThrow()
  })
})
