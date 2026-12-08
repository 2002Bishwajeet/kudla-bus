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

// Set once the app has changed hash itself, so back() stays inside the app on a cold deep link.
let moved = false

export function useRoute(): AppRoute {
  const [route, setRoute] = useState(() => parseRoute(location.hash))
  useEffect(() => {
    const on = () => {
      moved = true
      setRoute(parseRoute(location.hash))
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}

export function back(fallback: AppRoute): void {
  if (moved) history.back()
  else location.replace(href(fallback))
}
