// The one loader for network.json: fetched once per page, lookup maps built once.
import { useEffect, useState } from 'preact/hooks'
import type { SearchKind } from './routing/search'
import type { Network, Place, Route, Stop } from './types'

/** Lookups by id; ids that network.json's `moved` maps to a current one find that one too. */
export interface NetworkData {
  network: Network
  stopById: Map<string, Stop>
  placeById: Map<string, Place>
  routeById: Map<string, Route>
}

export type NetworkState =
  | { status: 'loading' }
  | { status: 'ready'; data: NetworkData }
  | { status: 'error' }

let pending: Promise<NetworkData> | undefined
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

/** The id a stop, place or route has now: `id`, or the one it moved to; undefined when nothing has it. */
export function currentId(data: NetworkData, kind: SearchKind, id: string): string | undefined {
  const byKind = { stop: data.stopById, place: data.placeById, route: data.routeById }
  return byKind[kind].get(id)?.id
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

export function loadNetwork(): Promise<NetworkData> {
  if (!pending) {
    pending = fetch(import.meta.env.BASE_URL + 'data/network.json')
      .then((r) => {
        if (!r.ok) throw new Error(`network.json: ${r.status}`)
        return r.json() as Promise<Network>
      })
      .then((network) => (loaded = indexNetwork(network)))
    // Offline before the first cache: forget the failure so "Try again" fetches anew.
    pending.catch(() => (pending = undefined))
  }
  return pending
}

export function useNetwork(): NetworkState & { retry: () => void } {
  const [state, setState] = useState<NetworkState>(() =>
    loaded ? { status: 'ready', data: loaded } : { status: 'loading' },
  )
  useEffect(() => {
    if (state.status !== 'loading') return
    let live = true
    loadNetwork().then(
      (data) => live && setState({ status: 'ready', data }),
      () => live && setState({ status: 'error' }),
    )
    return () => {
      live = false
    }
  }, [state.status])
  return { ...state, retry: () => setState({ status: 'loading' }) }
}
