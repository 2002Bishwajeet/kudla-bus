// The one loader for network.json: fetched once per page, lookup maps built once.
import { useEffect, useState } from 'preact/hooks'
import type { Lang, Network, Route, Stop } from './types'

/** The OSM name in the reader's language when there is one; never a translation. */
export const stopName = (s: Stop | undefined, lang: Lang): string => (s ? s.name[lang] || s.name.en : '')

export interface NetworkData {
  network: Network
  stopById: Map<string, Stop>
  routeById: Map<string, Route>
}

export type NetworkState =
  | { status: 'loading' }
  | { status: 'ready'; data: NetworkData }
  | { status: 'error' }

let pending: Promise<NetworkData> | undefined
let loaded: NetworkData | undefined

export function loadNetwork(): Promise<NetworkData> {
  if (!pending) {
    pending = fetch(import.meta.env.BASE_URL + 'data/network.json')
      .then((r) => {
        if (!r.ok) throw new Error(`network.json: ${r.status}`)
        return r.json() as Promise<Network>
      })
      .then((network) => {
        loaded = {
          network,
          stopById: new Map((network.stops || []).map((s) => [s.id, s])),
          routeById: new Map((network.routes || []).map((r) => [r.id, r])),
        }
        return loaded
      })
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
