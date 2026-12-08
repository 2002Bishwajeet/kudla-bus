import { describe, it, expect } from 'vitest'
import { distance, walkMinutes, minutes, stopDistance } from '../src/format'
import { setLang } from '../src/i18n/t'

describe('format', () => {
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
  it('stopDistance reads "about" only for an approximate stop (#101)', () => {
    setLang('en')
    expect(stopDistance({}, 300, 'en')).toBe('300 m')
    expect(stopDistance({ approx: true }, 300, 'en')).toBe('about 300 m')
    setLang('kn')
    expect(stopDistance({ approx: true }, 300, 'kn')).toBe(`ಸುಮಾರು ${distance(300, 'kn')}`)
    setLang('en')
  })
})
