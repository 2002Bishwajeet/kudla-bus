import { number } from './format'
import { getLang, t } from './i18n/t'
import type { Departures, Route } from './types'

const IST_MS = 330 * 60_000

const runsOn = (days: Departures['days'], weekday: number): boolean =>
  days === 'daily' || (days === 'sundays' ? weekday === 0 : weekday !== 0)

/** The next `n` departure times ("HH:MM") from `now`, rolling over to the next day's first buses. "weekdays" is Monday to Saturday. */
export function nextDepartures(departures: Departures[], now: Date, n = 2): string[] {
  const local = new Date(now.getTime() + IST_MS)
  const weekday = local.getUTCDay()
  const clock = local.toISOString().slice(11, 16)
  const timesOn = (day: number) =>
    Array.from(new Set(departures.filter((d) => runsOn(d.days, day)).flatMap((d) => d.times))).sort()
  return [...timesOn(weekday).filter((t) => t >= clock), ...timesOn((weekday + 1) % 7)].slice(0, n)
}

/** True when a timing was last checked more than six calendar months before today in Mangalore. */
export function mayHaveChanged(checked: string, now: Date): boolean {
  const [y, m, d] = checked.split('-').map(Number)
  return now.getTime() + IST_MS >= Date.UTC(y, m - 1 + 6, d + 1)
}

/** "about every 10 min", the published text for an irregular route, or "" when nobody knows. */
export const frequency = (route: Route): string =>
  route.headwayMin
    ? t('everyMin', { min: number(route.headwayMin, getLang()) })
    : route.headwayText === 'Unknown'
      ? ''
      : route.headwayText

/** "10:40, 10:55" from these departures, and whether their timing may have changed; undefined when no bus is left. */
export function upcoming(departures: Departures[], now: Date): { times: string; stale: boolean } | undefined {
  const times = nextDepartures(departures, now)
  if (!times.length) return undefined
  return { times: times.join(', '), stale: departures.some((d) => mayHaveChanged(d.checked, now)) }
}

/** One line for boarding at `stopId`: the next departures from there, else how often the route runs. */
export function timing(route: Route, stopId: string, now: Date): string {
  const u = upcoming((route.departures || []).filter((d) => d.fromStopId === stopId), now)
  if (!u) return frequency(route)
  const next = t('nextTimes', { times: u.times })
  return u.stale ? `${next} · ${t('mayHaveChanged')}` : next
}
