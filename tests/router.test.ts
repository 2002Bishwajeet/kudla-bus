import { describe, expect, it } from 'vitest'
import { backTarget, href, nextDepth, parseRoute } from '../src/router'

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

  it('accepts a hash without the leading slash or #', () => {
    expect(parseRoute('routes')).toEqual({ name: 'routes', params: {} })
    expect(parseRoute('#settings')).toEqual({ name: 'settings', params: {} })
  })
})

describe('href', () => {
  it('builds hashes that parse back to the same route', () => {
    const routes = [
      { name: 'nearby', params: {} },
      { name: 'routes', params: {} },
      { name: 'settings', params: {} },
      { name: 'trip', params: {} },
      { name: 'route', params: { id: 'ksrtc/1 A' } },
      { name: 'plan', params: {} },
      { name: 'plan', params: { to: { kind: 'place', id: 'Forum Fiza & Mall' } } },
      { name: 'plan', params: { to: { kind: 'stop', id: 'urwa' }, from: { kind: 'stop', id: 'state-bank' } } },
    ] as const
    for (const r of routes) expect(parseRoute(href(r))).toEqual(r)
  })

  it('writes the documented shapes', () => {
    expect(href({ name: 'nearby', params: {} })).toBe('#/nearby')
    expect(href({ name: 'route', params: { id: '37A' } })).toBe('#/route/37A')
    expect(
      href({ name: 'plan', params: { to: { kind: 'stop', id: 'urwa' }, from: { kind: 'stop', id: 'state-bank' } } }),
    ).toBe('#/plan?to=stop:urwa&from=stop:state-bank')
  })
})

describe('back after a cold deep link', () => {
  const routes = { name: 'routes', params: {} } as const
  const detail = { name: 'route', params: { id: '37A' } } as const
  const nearby = { name: 'nearby', params: {} } as const

  it('deep link -> back -> back never leaves the app', () => {
    let d = nextDepth(null, 0, true) // cold open on #/route/37A
    expect(d).toBe(0)
    const first = backTarget(d, detail, routes)
    expect(first).toEqual(routes) // replaces the entry, no history.back()
    d = nextDepth(null, d, true) // our own replace
    expect(d).toBe(0)
    expect(backTarget(d, routes, routes)).toEqual(nearby)
  })

  it('uses history.back() once the app has pushed entries', () => {
    let d = nextDepth(null, 0, true)
    d = nextDepth(null, d, false) // link click
    expect(d).toBe(1)
    expect(backTarget(d, detail, routes)).toBeNull()
    d = nextDepth({ d: 0 }, d, false) // popstate restores the stored depth
    expect(backTarget(d, routes, routes)).toEqual(nearby)
  })
})
