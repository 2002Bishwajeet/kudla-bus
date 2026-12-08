const NEW_ISSUE = 'https://github.com/2002Bishwajeet/kudla-bus/issues/new'
const EMAIL = ''
const ROUGH_FIX_M = 50

/** One bus as the app showed it: its number and the stops it named, in riding order. */
export interface ShownRide {
  route: string
  stops: string[]
}

export interface Correction {
  shown: ShownRide[]
  trip?: { from: string; to: string }
  version: string
}

export interface StopLocation {
  stop: string
  route?: string
  lat: number
  lon: number
  accuracy: number
  version: string
}

interface Draft {
  title: string
  body: string
}

const QUESTIONS = [
  'Which bus actually goes there?',
  'Its stops, in order, as far as you know:',
  'How do you know? (I ride it / I board it at the stand / the bus signboard)',
]

const ends = (stops: string[]) => `${stops[0]} → ${stops[stops.length - 1]}`

function correctionFields({ shown, trip, version }: Correction) {
  const buses = shown.map((r) => r.route).join(' + ')
  return {
    title: buses ? `Wrong bus: ${buses}${trip ? ` from ${trip.from} to ${trip.to}` : ''}` : 'Route correction',
    shown: shown.map((r) => `${r.route}: ${ends(r.stops)}\nStops: ${r.stops.join(', ')}`).join('\n\n'),
    trip: trip ? ends([trip.from, trip.to]) : '',
    version,
  }
}

function correction(c: Correction): Draft {
  const { title, shown, trip, version } = correctionFields(c)
  return {
    title,
    body: [shown && `What the app showed:\n${shown}`, trip && `My trip: ${trip}`, `Data version: ${version}`, ...QUESTIONS]
      .filter(Boolean)
      .join('\n\n'),
  }
}

const coordinates = ({ lat, lon }: StopLocation) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`

function stopLocation(h: StopLocation): Draft {
  return {
    title: `Stop location: ${h.stop}`,
    body: [
      `Stop: ${h.stop}`,
      h.route && `Route: ${h.route}`,
      `Coordinates: ${coordinates(h)}`,
      `Accuracy: ${Math.round(h.accuracy)} m`,
      `Data version: ${h.version}`,
      'I was standing at this stop when I sent this.',
    ]
      .filter(Boolean)
      .join('\n'),
  }
}

const enc = encodeURIComponent
const mailto = ({ title, body }: Draft) => `mailto:${EMAIL}?subject=${enc(title)}&body=${enc(body)}`

const form = (template: string, fields: Record<string, string | undefined>) =>
  `${NEW_ISSUE}?template=${template}&${Object.entries(fields)
    .flatMap(([k, v]) => (v ? [`${k}=${enc(v)}`] : []))
    .join('&')}`

export const canEmail = EMAIL !== ''

export const isRough = (accuracy: number): boolean => accuracy > ROUGH_FIX_M

/** Prefills the fields of .github/ISSUE_TEMPLATE/route-correction.yml by their ids. */
export const correctionHref = (c: Correction): string => form('route-correction.yml', correctionFields(c))

export const correctionMailto = (c: Correction): string => mailto(correction(c))

/** Prefills the fields of .github/ISSUE_TEMPLATE/stop-location.yml by their ids. */
export function stopLocationHref(h: StopLocation): string {
  const { title, body } = stopLocation(h)
  return form('stop-location.yml', { title, stop: h.stop, route: h.route, coordinates: coordinates(h), details: body })
}

export const stopLocationMailto = (h: StopLocation): string => mailto(stopLocation(h))
