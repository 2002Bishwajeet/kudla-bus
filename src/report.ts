import { version as appVersion } from '../package.json'
import type { Route } from './types'

const ROUGH_FIX_M = 50
const MAX_ACCURACY_M = 10_000
const MAX_TEXT = 1000

/** What a rider says is wrong: the buses the app showed, the trip they searched, and the data version. */
export interface Correction {
  routes: string[]
  trip?: { from: string; to: string }
  version: string
}

export const isRough = (accuracy: number): boolean => accuracy > ROUGH_FIX_M

/** The body of POST /reports on the report worker (docs/SPEC.md → Report worker). */
export interface WorkerReport {
  kind: 'stop-mark' | 'problem'
  appVersion: string
  clientId: string
  lat?: number
  lon?: number
  accuracy?: number
  stopId?: string
  route?: string
  toward?: string
  text?: string
}

export interface StopMark {
  stopId?: string
  stop: string
  route?: string
  toward?: string
  lat: number
  lon: number
  accuracy: number
}

const round5 = (x: number) => Math.round(x * 1e5) / 1e5

export const stopMark = ({ stopId, stop, route, toward, lat, lon, accuracy }: StopMark, clientId: string): WorkerReport => ({
  kind: 'stop-mark',
  appVersion,
  clientId,
  lat: round5(lat),
  lon: round5(lon),
  accuracy: Math.min(Math.round(accuracy), MAX_ACCURACY_M),
  stopId,
  route,
  toward,
  text: stopId ? undefined : stop,
})

export function problem({ routes, trip, version }: Correction, text: string, clientId: string): WorkerReport {
  const title = `Wrong bus: ${routes.join(' + ')}${trip ? ` from ${trip.from} to ${trip.to}` : ''}`
  return { kind: 'problem', appVersion, clientId, text: `${title}\nData version: ${version}\n\n${text}`.slice(0, MAX_TEXT) }
}

/** The stops a bus on `route` heads for from `stopId`: the next one, and on a two-way route the one before. */
export function towards(route: Route, stopId: string): string[] {
  const i = route.stopIds.indexOf(stopId)
  if (i < 0) return []
  return [route.stopIds[i + 1], route.oneWay ? undefined : route.stopIds[i - 1]].filter((id): id is string => !!id)
}
