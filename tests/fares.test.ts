import { beforeAll, describe, expect, it } from 'vitest'
import fares from '../data/manual/fares.json'
import { fareText, quoteFare } from '../src/fares'
import en from '../src/i18n/en.json'
import { loadLang, setLang } from '../src/i18n/t'
import type { Fare } from '../src/types'

const privateFare: Fare = {
  operator: 'private',
  minimumInr: 13,
  studentDiscountPct: 60,
  studentNote: 'studentOff.card',
  source: 'Daijiworld, Jun 2026',
  checked: '2026-06-13',
}
const ksrtc: Fare = { operator: 'ksrtc', minimumInr: 15, studentNote: '', source: 'Daijiworld, Nov 2026', checked: '2026-11-30' }
const staged: Fare = {
  ...privateFare,
  stages: [
    { upToStops: 8, inr: 20 },
    { upToStops: 4, inr: 13 },
    { upToStops: 12, inr: 24 },
  ],
}

beforeAll(() => {
  setLang('en')
  return Promise.all([loadLang('kn'), loadLang('hi')])
})

describe('quoteFare', () => {
  it('quotes "from" the minimum while no stage fares are collected', () => {
    expect(quoteFare([privateFare, ksrtc], 'private')).toEqual({ inr: 13, exact: false, studentPct: 60, studentNote: 'studentOff.card' })
    expect(quoteFare([privateFare, ksrtc], 'ksrtc', 5)).toEqual({ inr: 15, exact: false, studentPct: undefined, studentNote: '' })
  })

  it('computes an exact fare from stops ridden once stages exist', () => {
    expect(quoteFare([staged], 'private', 1)).toMatchObject({ inr: 13, exact: true })
    expect(quoteFare([staged], 'private', 4)).toMatchObject({ inr: 13, exact: true })
    expect(quoteFare([staged], 'private', 5)).toMatchObject({ inr: 20, exact: true })
    expect(quoteFare([staged], 'private', 12)).toMatchObject({ inr: 24, exact: true })
  })

  it('never shows an exact fare beyond the collected stages', () => {
    expect(quoteFare([staged], 'private', 13)).toMatchObject({ inr: 24, exact: false })
  })

  it('without a trip, a staged operator still shows "from" the minimum', () => {
    expect(quoteFare([staged], 'private')).toMatchObject({ inr: 13, exact: false })
  })

  it('has nothing to say for an operator with no fare entry', () => {
    expect(quoteFare([privateFare], 'ksrtc')).toBeUndefined()
  })
})

describe('fareText', () => {
  it('shows "from ₹X" and the student line', () => {
    expect(fareText([privateFare], 'private')).toEqual({ fare: 'from ₹13', student: 'Students: 60% off with student card' })
  })

  it('omits the student line when there is no concession', () => {
    expect(fareText([ksrtc], 'ksrtc')).toEqual({ fare: 'from ₹15' })
  })

  it('shows an exact fare only when it was collected', () => {
    expect(fareText([staged], 'private', 6)?.fare).toBe('₹20')
    expect(fareText([staged], 'private', 40)?.fare).toBe('from ₹24')
  })

  it('reads well without a student note', () => {
    expect(fareText([{ ...privateFare, studentNote: '' }], 'private')?.student).toBe('Students: 60% off')
  })

  it('is undefined for an unknown operator', () => {
    expect(fareText([], 'private')).toBeUndefined()
  })

  it('takes the student line from a translated key named in the data', () => {
    for (const f of fares) if (f.studentNote) expect(en).toHaveProperty([f.studentNote])
  })

  it('has no English inside Kannada or Hindi fare strings', () => {
    for (const lang of ['kn', 'hi'] as const) {
      setLang(lang)
      for (const fare of [privateFare, staged, { ...privateFare, studentNote: '' }]) {
        const text = fareText([fare], 'private', 6)!
        expect(`${text.fare} ${text.student}`).not.toMatch(/[A-Za-z]/)
      }
    }
    setLang('en')
  })
})
