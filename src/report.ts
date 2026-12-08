const NEW_ISSUE = 'https://github.com/2002Bishwajeet/kudla-bus/issues/new'
const EMAIL = ''
const ROUGH_FIX_M = 50

export interface ReportContext {
  route?: string
  stop?: string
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

function problem({ route, stop, version }: ReportContext): Draft {
  const subject = [route && `route ${route}`, stop && `stop ${stop}`].filter(Boolean).join(', ')
  return {
    title: subject ? `Data problem: ${subject}` : 'Data problem',
    body:
      [route && `Route: ${route}`, stop && `Stop: ${stop}`, `Data version: ${version}`].filter(Boolean).join('\n') +
      '\n\nWhat is wrong, and what is right?\n',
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

export const isRough = (accuracy: number): boolean => accuracy > ROUGH_FIX_M

export function reportIssueHref(c: ReportContext): string {
  const { title, body } = problem(c)
  return `${NEW_ISSUE}?labels=data&title=${enc(title)}&body=${enc(body)}`
}

export const reportMailto = (c: ReportContext): string => mailto(problem(c))

/** Prefills the fields of .github/ISSUE_TEMPLATE/stop-location.yml by their ids. */
export function stopLocationHref(h: StopLocation): string {
  const { title, body } = stopLocation(h)
  const fields = { title, stop: h.stop, ...(h.route && { route: h.route }), coordinates: coordinates(h), details: body }
  return `${NEW_ISSUE}?template=stop-location.yml&${Object.entries(fields).map(([k, v]) => `${k}=${enc(v)}`).join('&')}`
}

export const stopLocationMailto = (h: StopLocation): string => mailto(stopLocation(h))
