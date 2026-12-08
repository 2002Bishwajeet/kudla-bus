// Scheduled departures (docs/SPEC.md → Timings). Times are Mangalore wall-clock times; India has one
// zone at UTC+05:30 and no daylight saving, so a fixed offset is exact and needs no Intl time-zone data.
import type { Departures } from './types'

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
