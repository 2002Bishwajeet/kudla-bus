import { afterEach, describe, expect, it, vi } from 'vitest'
import { backTarget, href, navKind, nextDepth, parseRoute, PRIVACY_HREF, transition } from '../src/router'
import { targetOf } from '../src/names'

describe('parseRoute', () => {
  it('defaults to nearby', () => {
    for (const h of ['', '#', '#/', '#/nearby', '#/nearby/', '#/nope', '#/route', '#/route/']) {
      expect(parseRoute(h), h).toEqual({ name: 'nearby', params: {} })
    }
  })

  it('parses the tab and screen routes', () => {
    expect(parseRoute('#/routes')).toEqual({ name: 'routes', params: {} })
    expect(parseRoute('#/settings')).toEqual({ name: 'settings', params: {} })
    expect(parseRoute('#/trip')).toEqual({ name: 'trip', params: {} })
    expect(parseRoute(PRIVACY_HREF)).toEqual({ name: 'privacy', params: {} })
    expect(parseRoute('#/plan')).toEqual({ name: 'plan', params: {} })
  })

  it('parses a route id, decoding it', () => {
    expect(parseRoute('#/route/37A')).toEqual({ name: 'route', params: { id: '37A' } })
    expect(parseRoute('#/route/ksrtc%2F1')).toEqual({ name: 'route', params: { id: 'ksrtc/1' } })
    expect(parseRoute('#/route/%E0%A4%')).toEqual({ name: 'nearby', params: {} })
  })

  it('parses plan endpoints as kind:id refs', () => {
    expect(parseRoute('#/plan?to=stop:urwa-store&from=place:Forum%20Fiza%20Mall')).toEqual({
      name: 'plan',
      params: { to: { kind: 'stop', id: 'urwa-store' }, from: { kind: 'place', id: 'Forum Fiza Mall' } },
    })
    expect(parseRoute('#/plan?to=stop:a:b')).toEqual({ name: 'plan', params: { to: { kind: 'stop', id: 'a:b' } } })
  })

  it('drops malformed plan refs', () => {
    expect(parseRoute('#/plan?to=bus:37A&from=stop:')).toEqual({ name: 'plan', params: {} })
    expect(parseRoute('#/plan?to=urwa')).toEqual({ name: 'plan', params: {} })
  })

  it('parses the selected stop on Nearby', () => {
    expect(parseRoute('#/nearby?stop=urwa-store')).toEqual({ name: 'nearby', params: { stop: 'urwa-store' } })
    expect(parseRoute('#/nearby?stop=')).toEqual({ name: 'nearby', params: {} })
  })

  it('parses the selected trip on Plan', () => {
    expect(parseRoute('#/plan?to=stop:urwa&trip=13%3E45f')).toEqual({
      name: 'plan',
      params: { to: { kind: 'stop', id: 'urwa' }, trip: '13>45f' },
    })
    expect(parseRoute('#/plan?trip=')).toEqual({ name: 'plan', params: {} })
  })

  it('accepts a hash without the leading slash or #', () => {
    expect(parseRoute('routes')).toEqual({ name: 'routes', params: {} })
    expect(parseRoute('#settings')).toEqual({ name: 'settings', params: {} })
  })
})

describe('href', () => {
  it('builds hashes that parse back to the same route', () => {
    const routes = [
      { name: 'nearby', params: {} },
      { name: 'nearby', params: { stop: 'urwa & co' } },
      { name: 'routes', params: {} },
      { name: 'settings', params: {} },
      { name: 'trip', params: {} },
      { name: 'route', params: { id: 'ksrtc/1 A' } },
      { name: 'plan', params: {} },
      { name: 'plan', params: { to: { kind: 'place', id: 'Forum Fiza & Mall' } } },
      { name: 'plan', params: { to: { kind: 'stop', id: 'urwa' }, from: { kind: 'stop', id: 'state-bank' } } },
      { name: 'plan', params: { to: { kind: 'stop', id: 'urwa' }, trip: '13>45f&x' } },
    ] as const
    for (const r of routes) expect(parseRoute(href(r))).toEqual(r)
  })

  it('writes the documented shapes', () => {
    expect(href({ name: 'nearby', params: {} })).toBe('#/nearby')
    expect(href({ name: 'route', params: { id: '37A' } })).toBe('#/route/37A')
    expect(
      href({ name: 'plan', params: { to: { kind: 'stop', id: 'urwa' }, from: { kind: 'stop', id: 'state-bank' } } }),
    ).toBe('#/plan?to=stop:urwa&from=stop:state-bank')
    expect(href({ name: 'nearby', params: { stop: 'urwa' } })).toBe('#/nearby?stop=urwa')
    expect(href({ name: 'plan', params: { to: { kind: 'stop', id: 'urwa' }, trip: '13>45f' } })).toBe(
      '#/plan?to=stop:urwa&trip=13%3E45f',
    )
  })
})

describe('targetOf', () => {
  it('plans to a stop or place pick, from my location or from the given start', () => {
    const from = { kind: 'stop', id: 'state-bank' } as const
    expect(targetOf('stop', 'urwa')).toBe('#/plan?to=stop:urwa')
    expect(targetOf('place', '3', from)).toBe('#/plan?to=place:3&from=stop:state-bank')
  })

  it('opens a route pick whatever the start', () => {
    expect(targetOf('route', '37a', { kind: 'stop', id: 'state-bank' })).toBe('#/route/37a')
  })
})

describe('back after a cold deep link', () => {
  const routes = { name: 'routes', params: {} } as const
  const detail = { name: 'route', params: { id: '37A' } } as const
  const nearby = { name: 'nearby', params: {} } as const

  it('deep link -> back -> back never leaves the app', () => {
    let d = nextDepth(null, 0, true)
    expect(d).toBe(0)
    const first = backTarget(d, detail, routes)
    expect(first).toEqual(routes)
    d = nextDepth(null, d, true)
    expect(d).toBe(0)
    expect(backTarget(d, routes, routes)).toEqual(nearby)
  })

  it('uses history.back() once the app has pushed entries', () => {
    let d = nextDepth(null, 0, true)
    d = nextDepth(null, d, false)
    expect(d).toBe(1)
    expect(backTarget(d, detail, routes)).toBeNull()
    d = nextDepth({ d: 0 }, d, false)
    expect(backTarget(d, routes, routes)).toEqual(nearby)
  })
})

describe('navKind', () => {
  const r = parseRoute

  it('fades through between tabs', () => {
    expect(navKind(r('#/nearby'), r('#/routes'), false)).toBe('tab')
    expect(navKind(r('#/routes'), r('#/plan'), true)).toBe('tab')
  })

  it('moves along the shared axis into and out of a detail', () => {
    expect(navKind(r('#/routes'), r('#/route/37'), false)).toBe('fwd')
    expect(navKind(r('#/route/37'), r('#/routes'), true)).toBe('back')
    expect(navKind(r('#/plan'), r('#/trip'), false)).toBe('fwd')
    expect(navKind(r('#/nearby'), r('#/settings'), false)).toBe('fwd')
  })

  it('leaves changes within one screen alone', () => {
    expect(navKind(r('#/nearby'), r('#/nearby?stop=a'), false)).toBeUndefined()
    expect(navKind(r('#/plan?to=stop:a'), r('#/plan?to=stop:b'), false)).toBeUndefined()
  })
})

describe('transition', () => {
  afterEach(() => vi.unstubAllGlobals())
  const motion = (reduce: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: reduce }))
  const page = (
    start?: (cb: () => Promise<void>) => void,
    querySelector: (s: string) => unknown = () => null,
    finished: Promise<void> = new Promise(() => {}),
  ) =>
    vi.stubGlobal('document', {
      documentElement: { dataset: {} },
      startViewTransition: start && ((cb: () => Promise<void>) => (start(cb), { finished })),
      querySelector,
    })

  it('falls back to a plain update without startViewTransition', () => {
    page()
    motion(false)
    const update = vi.fn()
    transition(update, 'tab')
    expect(update).toHaveBeenCalledOnce()
  })

  it('updates plainly under reduced motion', () => {
    const start = vi.fn()
    page(start)
    motion(true)
    const update = vi.fn()
    transition(update)
    expect(update).toHaveBeenCalledOnce()
    expect(start).not.toHaveBeenCalled()
  })

  it('drops the tapped plate’s shared name once the old screen is captured, so the detail header owns it', async () => {
    let capture: (() => Promise<void>) | undefined
    const removeAttribute = vi.fn()
    const querySelector = vi.fn((s: string) => (s === '[data-morph]' ? { removeAttribute } : null))
    page((cb) => void (capture = cb), querySelector)
    motion(false)
    const update = vi.fn(() => expect(removeAttribute).toHaveBeenCalledWith('data-morph'))
    transition(update, 'fwd')
    expect(removeAttribute).not.toHaveBeenCalled()
    await capture!()
    expect(update).toHaveBeenCalledOnce()
  })

  it('runs updates made before the capture in one transition, tagged with the last kind', async () => {
    let capture: (() => Promise<void>) | undefined
    const start = vi.fn((cb: () => Promise<void>) => void (capture = cb))
    page(start)
    motion(false)
    const order: string[] = []
    transition(() => order.push('close search'))
    transition(() => order.push('route'), 'fwd')
    expect(order).toEqual([])
    expect(document.documentElement.dataset.nav).toBe('fwd')
    await capture!()
    expect(order).toEqual(['close search', 'route'])
    expect(start).toHaveBeenCalledOnce()
    transition(() => order.push('next'))
    expect(start).toHaveBeenCalledTimes(2)
    await capture!()
  })

  it('still applies the updates when the browser finishes the transition without calling them (#245)', async () => {
    let settle!: () => void
    page(vi.fn(), undefined, new Promise<void>((r) => (settle = r)))
    motion(false)
    const update = vi.fn()
    transition(update)
    expect(update).not.toHaveBeenCalled()
    settle()
    await vi.waitFor(() => expect(update).toHaveBeenCalledOnce())
    transition(update)
    expect(update).toHaveBeenCalledOnce()
  })

  it('does not apply the updates twice when the browser calls them and then finishes', async () => {
    let capture!: () => Promise<void>
    let settle!: () => void
    page((cb) => void (capture = cb), undefined, new Promise<void>((r) => (settle = r)))
    motion(false)
    const update = vi.fn()
    transition(update)
    await capture()
    settle()
    await Promise.resolve()
    await Promise.resolve()
    expect(update).toHaveBeenCalledOnce()
  })
})

describe('navigated', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  async function page(hash: string, morph?: { removeAttribute: (a: string) => void }) {
    const loc = { hash, replace: (h: string) => void (loc.hash = h) }
    const html = { dataset: {} as Record<string, string> }
    vi.stubGlobal('location', loc)
    vi.stubGlobal('history', { state: null, replaceState: vi.fn(), back: vi.fn() })
    vi.stubGlobal('scrollTo', vi.fn())
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.stubGlobal('document', {
      documentElement: html,
      startViewTransition: vi.fn(() => ({ finished: new Promise(() => {}) })),
      querySelector: (s: string) => (s === '[data-morph]' ? morph ?? null : null),
    })
    vi.resetModules()
    const router = await import('../src/router')
    const go = (to: string, show = vi.fn()) => {
      const old = `https://x/${loc.hash}`
      loc.hash = to
      router.navigated(old, show)
      return show
    }
    return { router, loc, html, go }
  }

  it('slides back when the back arrow replaces a cold deep link with its parent', async () => {
    const { router, loc, html } = await page('#/route/37')
    router.back(parseRoute('#/routes'))
    expect(loc.hash).toBe('#/routes')
    router.navigated('https://x/#/route/37', vi.fn())
    expect(html.dataset.nav).toBe('back')
  })

  it('drops the tapped plate’s shared name when the screen does not change', async () => {
    const removeAttribute = vi.fn()
    const { go } = await page('#/route/a', { removeAttribute })
    const show = go('#/route/b')
    expect(removeAttribute).toHaveBeenCalledWith('data-morph')
    expect(show).toHaveBeenCalledWith(parseRoute('#/route/b'))
  })
})
