// Hash router: #/nearby (default), #/plan?to=<kind>:<id>&from=<kind>:<id>, #/routes, #/route/<id>, #/settings, #/trip.
import { useEffect, useState } from 'preact/hooks'

export interface Ref {
  kind: 'stop' | 'place'
  id: string
}

export type AppRoute =
  | { name: 'nearby' | 'routes' | 'settings' | 'trip'; params: {} }
  | { name: 'route'; params: { id: string } }
  | { name: 'plan'; params: { to?: Ref; from?: Ref } }

const HOME: AppRoute = { name: 'nearby', params: {} }

function ref(s: string | null): Ref | undefined {
  const m = s ? /^(stop|place):(.+)$/.exec(s) : null
  return m ? { kind: m[1] as Ref['kind'], id: m[2] } : undefined
}

export function parseRoute(hash: string): AppRoute {
  const [path, query = ''] = hash.replace(/^#?\/?/, '').split('?')
  const [name, id] = path.split('/')
  switch (name) {
    case 'routes':
    case 'settings':
    case 'trip':
      return { name, params: {} }
    case 'route':
      try {
        return id ? { name, params: { id: decodeURIComponent(id) } } : HOME
      } catch {
        return HOME
      }
    case 'plan': {
      const q = new URLSearchParams(query)
      const to = ref(q.get('to'))
      const from = ref(q.get('from'))
      return { name, params: { ...(to && { to }), ...(from && { from }) } }
    }
    default:
      return HOME
  }
}

const enc = (r: Ref) => `${r.kind}:${encodeURIComponent(r.id)}`

export function href(r: AppRoute): string {
  if (r.name === 'route') return `#/route/${encodeURIComponent(r.params.id)}`
  if (r.name !== 'plan') return `#/${r.name}`
  const { to, from } = r.params
  const q = [to && `to=${enc(to)}`, from && `from=${enc(from)}`].filter(Boolean).join('&')
  return q ? `#/plan?${q}` : '#/plan'
}

// In-app history depth lives in history.state ({ d }), so it survives Back/Forward and reloads.
// 0 = the entry the app was opened on (a cold deep link included).
let depth = 0
let replacing = false

/** Depth after a hashchange: our own replace keeps 0, a fresh push (no state) is one deeper, Back/Forward restore. */
export function nextDepth(state: unknown, prev: number, own: boolean): number {
  const d = (state as { d?: unknown } | null)?.d
  if (typeof d === 'number') return d
  return own ? 0 : prev + 1
}

/** Where Back goes: history while there is in-app history, else the parent, else Nearby; never out of the app. */
export function backTarget(d: number, current: AppRoute, fallback: AppRoute): AppRoute | null {
  if (d > 0) return null
  return href(current) === href(fallback) ? HOME : fallback
}

function sync(state: unknown, own: boolean) {
  depth = nextDepth(state, depth, own)
  if (!(state as { d?: unknown } | null) || (state as { d?: unknown }).d !== depth) history.replaceState({ d: depth }, '')
}

export function useRoute(): AppRoute {
  const [route, setRoute] = useState(() => {
    sync(history.state, true)
    return parseRoute(location.hash)
  })
  useEffect(() => {
    const on = () => {
      const own = replacing
      replacing = false
      sync(history.state, own)
      setRoute(parseRoute(location.hash))
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}

export function back(fallback: AppRoute): void {
  const to = backTarget(depth, parseRoute(location.hash), fallback)
  if (!to) return history.back()
  const h = href(to)
  replacing = h !== location.hash
  location.replace(h)
}
