import { NO_LONGER_RUNS } from './no-longer-runs'
import { APP_VERSION as appVersion } from './version'
import { round5, type LatLon } from './routing/geo'
import type { Route } from './types'

const ROUGH_FIX_M = 50
const MAX_ACCURACY_M = 10_000
const MAX_TEXT = 1000

export interface Correction {
  /** The id of the route the report is about: on a trip, the first bus. */
  route: string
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
  /** Where a stop mark's point came from: the rider's location at the stop (the default) or a spot picked on the map. */
  source?: 'map'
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

/** A stop's right spot picked on the map: only that point goes, never the rider's location. */
export const mapMark = (stopId: string, route: string | undefined, { lat, lon }: LatLon, clientId: string): WorkerReport => ({
  kind: 'stop-mark',
  appVersion,
  clientId,
  lat: round5(lat),
  lon: round5(lon),
  stopId,
  route,
  source: 'map',
})

export function problem({ route, routes, trip, version }: Correction, text: string, clientId: string): WorkerReport {
  const shown = `Wrong bus: ${routes.join(' + ')}${trip ? ` from ${trip.from} to ${trip.to}` : ''}\nData version: ${version}`
  return { kind: 'problem', appVersion, clientId, route, text: `${text.slice(0, MAX_TEXT - shown.length - 2)}\n\n${shown}` }
}

/** A rider's word that the route with id `route` no longer runs, with their note if any, and no location (issue 304). */
export const noLongerRuns = (route: string, note: string, clientId: string): WorkerReport => ({
  kind: 'problem',
  appVersion,
  clientId,
  route,
  text: [NO_LONGER_RUNS, note.trim()].filter(Boolean).join('\n\n').slice(0, MAX_TEXT),
})

/** A problem report in the rider's words, from Settings → About or a stop's Fix this stop, about the stop or bus they chose, if any. */
export const feedback = (text: string, clientId: string, about: { stopId?: string; route?: string } = {}): WorkerReport => ({
  kind: 'problem',
  appVersion,
  clientId,
  ...about,
  text: text.slice(0, MAX_TEXT),
})

/** The stops a bus on `route` heads for from `stopId`: the next one, and on a two-way route the one before. */
export function towards(route: Route, stopId: string): string[] {
  const i = route.stopIds.indexOf(stopId)
  if (i < 0) return []
  return [route.stopIds[i + 1], route.oneWay ? undefined : route.stopIds[i - 1]].filter((id): id is string => !!id)
}
