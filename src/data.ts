// The one loader for network.json: fetched once per page, lookup maps built once.
import { useEffect, useState } from 'preact/hooks'
import { spotPlace } from './geocode'
import type { SearchKind } from './routing/search'
import type { Network, Place, Route, Stop } from './types'

/** Lookups by id; ids that network.json's `moved` maps to a current one find that one too. */
export interface NetworkData {
  network: Network
  stopById: Map<string, Stop>
  placeById: Map<string, Place>
  routeById: Map<string, Route>
}

export type Loadable<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error' }
export type NetworkState = Loadable<NetworkData>

const fetched = new Map<string, Promise<unknown>>()
let loaded: NetworkData | undefined

function byId<T extends { id: string }>(items: T[], moved: Record<string, string>): Map<string, T> {
  const map = new Map(items.map((x) => [x.id, x]))
  for (const [old, id] of Object.entries(moved)) map.set(old, map.get(id)!)
  return map
}

export function indexNetwork(network: Network): NetworkData {
  return {
    network,
    stopById: byId(network.stops, network.moved.stop),
    placeById: byId(network.places, network.moved.place),
    routeById: byId(network.routes, network.moved.route),
  }
}

/** A place by id: one from the data, or a spot read from its id. */
export const placeOf = (data: Pick<NetworkData, 'placeById'>, id: string): Place | undefined => data.placeById.get(id) ?? spotPlace(id)

/** The id a stop, place or route has now: `id`, or the one it moved to; undefined when nothing has it. */
export function currentId(data: NetworkData, kind: SearchKind, id: string): string | undefined {
  if (kind === 'place') return placeOf(data, id)?.id
  return (kind === 'stop' ? data.stopById : data.routeById).get(id)?.id
}

/** A `#/plan` trip key, the route ids of its rides joined by `>`, under the routes' current ids. */
export const currentTripKey = (data: NetworkData, key: string): string =>
  key.split('>').map((id) => currentId(data, 'route', id) ?? id).join('>')

/** Saved pins or recents with their current ids, each one once; those whose id nothing has are kept as they are. */
export function withCurrentIds<T extends { kind: SearchKind; id: string }>(data: NetworkData, items: T[]): T[] {
  const seen = new Set<string>()
  return items
    .map((x) => ({ ...x, id: currentId(data, x.kind, x.id) ?? x.id }))
    .filter((x) => !seen.has(`${x.kind}:${x.id}`) && !!seen.add(`${x.kind}:${x.id}`))
}

type Ref = { kind: string; id: string }

/** Whether `list` holds the stop, place or route `item`, matched on kind and id. */
export const hasRef = (list: Ref[], item: Ref): boolean => list.some((x) => x.kind === item.kind && x.id === item.id)

export function fetchDataOnce<T>(file: string): Promise<T> {
  let pending = fetched.get(file)
  if (!pending) {
    pending = fetch(import.meta.env.BASE_URL + 'data/' + file).then((r) => {
      if (!r.ok) throw new Error(`${file}: ${r.status}`)
      return r.json()
    })
    fetched.set(file, pending)
    // Offline before the first cache: forget the failure so "Try again" fetches anew.
    pending.catch(() => fetched.delete(file))
  }
  return pending as Promise<T>
}

export const loadNetwork = (): Promise<NetworkData> =>
  fetchDataOnce<Network>('network.json').then((network) => (loaded ??= indexNetwork(network)))

export function useLoad<T>(load: () => Promise<T>, wanted = true, initial?: T): Loadable<T> & { retry: () => void } {
  const [state, setState] = useState<Loadable<T>>(() => (initial ? { status: 'ready', data: initial } : { status: 'loading' }))
  useEffect(() => {
    if (!wanted || state.status !== 'loading') return
    let live = true
    load().then(
      (data) => live && setState({ status: 'ready', data }),
      () => live && setState({ status: 'error' }),
    )
    return () => {
      live = false
    }
  }, [state.status, wanted])
  return { ...state, retry: () => setState({ status: 'loading' }) }
}

export const useNetwork = () => useLoad(loadNetwork, true, loaded)
