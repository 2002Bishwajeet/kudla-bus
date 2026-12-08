import { beforeAll, describe, expect, it } from 'vitest'
import { frequency, mayHaveChanged, nextDepartures, timing, upcoming } from '../src/departures'
import { setLang } from '../src/i18n/t'
import type { Departures } from '../src/types'
import { route } from './fixtures/toy-network'

beforeAll(() => setLang('en'))

const dep = (days: Departures['days'], times: string[], fromStopId = 'state-bank'): Departures => ({
  fromStopId,
  times,
  days,
  source: 'timing board',
  checked: '2026-11-01',
})

// Instants written in India Standard Time (UTC+05:30). 2026-12-07 is a Monday, 2026-12-13 a Sunday.
const ist = (local: string) => new Date(`${local}+05:30`)

describe('nextDepartures', () => {
  const daily = [dep('daily', ['06:40', '10:40', '10:55', '11:10', '21:30'])]

  it('returns the next n departures from now', () => {
    expect(nextDepartures(daily, ist('2026-12-07T10:30'))).toEqual(['10:40', '10:55'])
    expect(nextDepartures(daily, ist('2026-12-07T10:30'), 3)).toEqual(['10:40', '10:55', '11:10'])
  })

  it('includes a bus leaving this minute', () => {
    expect(nextDepartures(daily, ist('2026-12-07T10:40'))).toEqual(['10:40', '10:55'])
  })

  it('reads the clock in Asia/Kolkata, not UTC', () => {
    // 05:00 UTC is 10:30 in Mangalore.
    expect(nextDepartures(daily, new Date('2026-12-07T05:00:00Z'))).toEqual(['10:40', '10:55'])
  })

  it('after the last bus, rolls over to the first buses of the next day', () => {
    expect(nextDepartures(daily, ist('2026-12-07T21:45'))).toEqual(['06:40', '10:40'])
  })

  it('fills from the next day when only one bus is left today', () => {
    expect(nextDepartures(daily, ist('2026-12-07T21:00'))).toEqual(['21:30', '06:40'])
  })

  it('crosses midnight into a bus just after it', () => {
    const late = [dep('daily', ['00:10', '05:00', '23:40'])]
    expect(nextDepartures(late, ist('2026-12-07T23:50'))).toEqual(['00:10', '05:00'])
    expect(nextDepartures(late, ist('2026-12-08T00:00'))).toEqual(['00:10', '05:00'])
  })

  it('uses the Mangalore date at midnight even when UTC is still on the previous day', () => {
    const sundays = [dep('sundays', ['00:30', '08:00'])]
    // Sunday 00:15 in Mangalore is Saturday 18:45 UTC.
    expect(nextDepartures(sundays, new Date('2026-12-12T18:45:00Z'))).toEqual(['00:30', '08:00'])
  })

  it('runs Sunday-only timings on Sundays only', () => {
    const sundays = [dep('sundays', ['08:00', '17:00'])]
    expect(nextDepartures(sundays, ist('2026-12-13T07:00'))).toEqual(['08:00', '17:00'])
    expect(nextDepartures(sundays, ist('2026-12-09T07:00'))).toEqual([])
    // Saturday night: the next buses are Sunday morning's.
    expect(nextDepartures(sundays, ist('2026-12-12T22:00'))).toEqual(['08:00', '17:00'])
    // Sunday after the last bus: Monday has none.
    expect(nextDepartures(sundays, ist('2026-12-13T18:00'))).toEqual([])
  })

  it('runs weekday timings Monday to Saturday', () => {
    const weekdays = [dep('weekdays', ['07:00'])]
    expect(nextDepartures(weekdays, ist('2026-12-12T06:00'))).toEqual(['07:00'])
    expect(nextDepartures(weekdays, ist('2026-12-13T06:00'), 1)).toEqual(['07:00']) // Monday's
    expect(nextDepartures(weekdays, ist('2026-12-12T08:00'))).toEqual([]) // Saturday evening, nothing on Sunday
  })

  it('merges weekday and Sunday tables, without duplicates', () => {
    const both = [dep('weekdays', ['07:00', '07:30']), dep('sundays', ['09:00']), dep('daily', ['07:30', '08:00'])]
    expect(nextDepartures(both, ist('2026-12-07T06:00'), 5)).toEqual(['07:00', '07:30', '08:00', '07:00', '07:30'])
    expect(nextDepartures(both, ist('2026-12-13T06:00'), 3)).toEqual(['07:30', '08:00', '09:00'])
  })

  it('returns nothing without timings', () => {
    expect(nextDepartures([], ist('2026-12-07T10:00'))).toEqual([])
  })
})

describe('mayHaveChanged', () => {
  it('flags timings checked more than six months ago', () => {
    expect(mayHaveChanged('2026-06-07', ist('2026-12-07T12:00'))).toBe(false)
    expect(mayHaveChanged('2026-06-07', ist('2026-12-08T00:00'))).toBe(true)
    expect(mayHaveChanged('2025-01-01', ist('2026-12-07T12:00'))).toBe(true)
    expect(mayHaveChanged('2026-11-30', ist('2026-12-07T12:00'))).toBe(false)
  })

  it('counts calendar months across a year end', () => {
    expect(mayHaveChanged('2026-08-31', ist('2027-02-28T12:00'))).toBe(false)
    expect(mayHaveChanged('2026-08-31', ist('2027-03-04T12:00'))).toBe(true)
  })
})

describe('frequency', () => {
  it('says how often a bus comes, else the published text', () => {
    expect(frequency(route('r1', '1', ['a', 'b'], 10))).toBe('about every 10 min')
    expect(frequency(route('r3', '3', ['a', 'b']))).toBe('Irregular')
  })

  it('says nothing when how often the bus comes is not known', () => {
    expect(frequency({ ...route('r3', '3', ['a', 'b']), headwayText: 'Unknown' })).toBe('')
    expect(frequency({ ...route('r3', '3', ['a', 'b']), headwayText: '' })).toBe('')
  })
})

describe('upcoming', () => {
  const now = ist('2026-12-07T10:30')

  it('names the next departures and whether they may have changed', () => {
    expect(upcoming([dep('daily', ['10:40', '10:55'])], now)).toEqual({ next: 'Next: 10:40, 10:55', stale: false })
    expect(upcoming([{ ...dep('daily', ['10:40', '10:55']), checked: '2026-05-01' }], now)).toEqual({
      next: 'Next: 10:40, 10:55',
      stale: true,
    })
  })

  it('is undefined when no bus is left to come', () => {
    expect(upcoming([dep('sundays', ['08:00'])], now)).toBeUndefined()
    expect(upcoming([], now)).toBeUndefined()
  })
})

describe('timing', () => {
  const now = ist('2026-12-07T10:30')
  const from = (fromStopId: string, checked = '2026-11-01'): Departures => ({
    ...dep('daily', ['06:40', '10:40', '10:55'], fromStopId),
    checked,
  })

  it('shows the frequency when there is no timetable', () => {
    expect(timing(route('r1', '1', ['a', 'b'], 10), 'a', now)).toBe('about every 10 min')
  })

  it('shows the published text for an irregular route', () => {
    expect(timing(route('r3', '3', ['a', 'b']), 'a', now)).toBe('Irregular')
  })

  it('is empty when neither times nor how often are known', () => {
    expect(timing({ ...route('r3', '3', ['a', 'b']), headwayText: 'Unknown' }, 'a', now)).toBe('')
  })

  it('shows the next departures from the boarding stop', () => {
    const r = { ...route('r1', '1', ['a', 'b'], 10), departures: [from('a')] }
    expect(timing(r, 'a', now)).toBe('Next: 10:40, 10:55')
  })

  it('ignores departure times from another stop', () => {
    const r = { ...route('r1', '1', ['a', 'b'], 10), departures: [from('b')] }
    expect(timing(r, 'a', now)).toBe('about every 10 min')
  })

  it('marks timings checked more than 6 months ago', () => {
    const r = { ...route('r1', '1', ['a', 'b'], 10), departures: [from('a', '2026-05-01')] }
    expect(timing(r, 'a', now)).toBe('Next: 10:40, 10:55 · may have changed')
  })
})
