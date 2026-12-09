import { beforeAll, describe, it, expect } from 'vitest'
import { atStop, distance, walkMinutes, minutes, number, unit, longDate, stopDistance } from '../src/format'
import { loadLang, setLang } from '../src/i18n/t'

beforeAll(() => loadLang('kn'))

describe('format', () => {
  it('formats numbers in the reader\'s language', () => {
    expect(number(1234, 'en')).toBe('1,234')
    expect(number(0.42, 'en', { style: 'percent' })).toBe('42%')
    expect(number(12, 'kn')).not.toBe('')
  })
  it('formats a unit with fixed digits', () => {
    expect(unit(12.345, 'megabyte', 'en', 1)).toBe('12.3 MB')
    expect(unit(52, 'megabyte', 'en', 1)).toBe('52.0 MB')
    expect(unit(52, 'megabyte', 'en', 1, 0)).toBe('52 MB')
    expect(unit(12.345, 'megabyte', 'en', 1, 0)).toBe('12.3 MB')
    expect(unit(5, 'minute', 'en')).toBe('5 min')
  })
  it('formats a long date', () => {
    expect(longDate(new Date('2026-12-08'), 'en', 'UTC')).toBe('December 8, 2026')
    expect(longDate(Date.UTC(2026, 0, 2, 12), 'en', 'UTC')).toBe('January 2, 2026')
  })
  it('formats distance in en', () => {
    expect(distance(850, 'en')).toBe('850 m')
    expect(distance(2300, 'en')).toBe('2.3 km')
    expect(distance(847, 'en')).toBe('850 m')
  })
  it('formats in kn and hi', () => {
    for (const l of ['kn', 'hi'] as const) {
      expect(distance(2300, l)).toMatch(/2\.3|२\.३|೨\.೩/)
      expect(distance(850, l)).not.toBe('')
      expect(minutes(5, l)).not.toBe('')
    }
  })
  it('walkMinutes', () => {
    expect(walkMinutes(75)).toBe(1)
    expect(walkMinutes(76)).toBe(2)
    expect(walkMinutes(0)).toBe(0)
  })
  it('minutes in en', () => {
    expect(minutes(5, 'en')).toBe('5 min')
  })
  it('atStop is under 30 m, where "0 m · 0 min walk" would read as nonsense (#134)', () => {
    expect(atStop({}, 0)).toBe(true)
    expect(atStop({}, 29)).toBe(true)
    expect(atStop({}, 30)).toBe(false)
  })
  it('atStop never claims an approximate stop, which sits on its landmark, not the boarding point (#134)', () => {
    expect(atStop({ approx: true }, 10)).toBe(false)
  })
  it('stopDistance reads "about" only for an approximate stop (#101)', () => {
    setLang('en')
    expect(stopDistance({}, 300, 'en')).toBe('300 m')
    expect(stopDistance({ approx: true }, 300, 'en')).toBe('about 300 m')
    setLang('kn')
    expect(stopDistance({ approx: true }, 300, 'kn')).toBe(`ಸುಮಾರು ${distance(300, 'kn')}`)
    setLang('en')
  })
})
