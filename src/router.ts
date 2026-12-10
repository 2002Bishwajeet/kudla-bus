// Hash router: #/nearby?stop=<id> (default), #/plan?to=<kind>:<id>&from=<kind>:<id>&trip=<key>, #/routes,
// #/route/<id>, #/settings, #/privacy, #/trip. stop and trip select the detail shown beside the list on wide screens.
import { useEffect, useState } from 'preact/hooks'
import { reducedMotion } from './haptics'
import { isIos } from './ios'
import { clearMorph } from './ui/morph'

export interface Ref {
  kind: 'stop' | 'place'
  id: string
}

export type AppRoute =
  | { name: 'routes' | 'settings' | 'privacy' | 'trip'; params: {} }
  | { name: 'nearby'; params: { stop?: string } }
  | { name: 'route'; params: { id: string } }
  | { name: 'plan'; params: { to?: Ref; from?: Ref; trip?: string } }

const HOME: AppRoute = { name: 'nearby', params: {} }

export const PRIVACY_HREF = '#/privacy'

function ref(s: string | null): Ref | undefined {
  const m = s ? /^(stop|place):(.+)$/.exec(s) : null
  return m ? { kind: m[1] as Ref['kind'], id: m[2] } : undefined
}

export function parseRoute(hash: string): AppRoute {
  const [path, query = ''] = hash.replace(/^#?\/?/, '').split('?')
  const [name, id] = path.split('/')
  const q = new URLSearchParams(query)
  switch (name) {
    case 'routes':
    case 'settings':
    case 'privacy':
    case 'trip':
      return { name, params: {} }
    case 'route':
      try {
        return id ? { name, params: { id: decodeURIComponent(id) } } : HOME
      } catch {
        return HOME
      }
    case 'plan': {
      const to = ref(q.get('to'))
      const from = ref(q.get('from'))
      const trip = q.get('trip')
      return { name, params: { ...(to && { to }), ...(from && { from }), ...(trip && { trip }) } }
    }
    case 'nearby': {
      const stop = q.get('stop')
      return stop ? { name, params: { stop } } : HOME
    }
    default:
      return HOME
  }
}

const enc = (r: Ref) => `${r.kind}:${encodeURIComponent(r.id)}`

export function href(r: AppRoute): string {
  if (r.name === 'route') return `#/route/${encodeURIComponent(r.params.id)}`
  const { stop, to, from, trip } = r.params as { stop?: string; to?: Ref; from?: Ref; trip?: string }
  const q = [
    stop && `stop=${encodeURIComponent(stop)}`,
    to && `to=${enc(to)}`,
    from && `from=${enc(from)}`,
    trip && `trip=${encodeURIComponent(trip)}`,
  ]
    .filter(Boolean)
    .join('&')
  return q ? `#/${r.name}?${q}` : `#/${r.name}`
}

let depth = 0
let replacing = false

export function nextDepth(state: unknown, prev: number, own: boolean): number {
  const d = (state as { d?: unknown } | null)?.d
  if (typeof d === 'number') return d
  return own ? 0 : prev + 1
}

export function backTarget(d: number, current: AppRoute, fallback: AppRoute): AppRoute | null {
  if (d > 0) return null
  return href(current) === href(fallback) ? HOME : fallback
}

function sync(state: unknown, own: boolean) {
  depth = nextDepth(state, depth, own)
  if ((state as { d?: unknown } | null)?.d !== depth) history.replaceState({ d: depth }, '')
}

if (typeof history !== 'undefined') sync(history.state, true)

export type Nav = 'tab' | 'fwd' | 'back' | 'open' | 'close'

const TABS = ['nearby', 'plan', 'routes']

const detail = (r: AppRoute) => (r.name === 'nearby' ? r.params.stop : r.name === 'plan' ? r.params.trip : undefined)

const planned = (r: AppRoute) => r.name === 'plan' && !!r.params.to

export function navKind(from: AppRoute, to: AppRoute, back: boolean): Nav | undefined {
  if (from.name === to.name) {
    if (detail(to) === detail(from)) return undefined
    return detail(to) ? 'open' : 'close'
  }
  if (!TABS.includes(from.name) || !TABS.includes(to.name)) return back ? 'back' : 'fwd'
  if (planned(to) && !back) return 'open'
  if (planned(from) && back) return 'close'
  return 'tab'
}

let batch: (() => void)[] | undefined
let latest: ViewTransition | undefined
const STUCK_MS = 1500

// iOS WebKit stalls a view transition until the next scroll, leaving the old screen frozen over the new one.
const transitionsWork = (): boolean =>
  !!document.startViewTransition && !reducedMotion() && !isIos(navigator.userAgent, navigator.maxTouchPoints || 0)

export function transition(update: () => void, nav = ''): void {
  if (!transitionsWork()) return update()
  document.documentElement.dataset.nav = nav
  if (batch) return void batch.push(update)
  const updates = (batch = [update])
  const running = (latest = document.startViewTransition(async () => {
    batch = undefined
    clearMorph()
    updates.forEach((u) => u())
  }))
  // A transition left running hides every named element behind its snapshot; end any that outlives every animation.
  const stuck = setTimeout(() => running.skipTransition(), STUCK_MS)
  void running.finished.finally(() => {
    clearTimeout(stuck)
    if (latest === running) delete document.documentElement.dataset.nav
  })
}

export function navigated(oldURL: string, show: (to: AppRoute) => void): void {
  const own = replacing
  const was = depth
  replacing = false
  sync(history.state, own)
  const from = parseRoute(new URL(oldURL).hash)
  const to = parseRoute(location.hash)
  const update = () => {
    scrollTo(0, 0)
    show(to)
  }
  const nav = navKind(from, to, own || depth < was)
  nav ? transition(update, nav) : (clearMorph(), update())
}

export function useRoute(): AppRoute {
  const [route, setRoute] = useState(() => parseRoute(location.hash))
  useEffect(() => {
    const on = (e: HashChangeEvent) => navigated(e.oldURL, setRoute)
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
