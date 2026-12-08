import { number } from './format'
import { getLang, t } from './i18n/t'
import type { Fare, Operator } from './types'

export interface FareQuote {
  inr: number
  exact: boolean
  studentPct?: number
  studentNote: string
}

export function quoteFare(fares: Fare[], operator: Operator, stopsRidden?: number): FareQuote | undefined {
  const f = fares.find((x) => x.operator === operator)
  if (!f) return undefined
  const student = { studentPct: f.studentDiscountPct, studentNote: f.studentNote }
  const stages = (f.stages || []).slice().sort((a, b) => a.upToStops - b.upToStops)
  if (stopsRidden === undefined || !stages.length) return { inr: f.minimumInr, exact: false, ...student }
  const stage = stages.find((s) => stopsRidden <= s.upToStops)
  if (stage) return { inr: stage.inr, exact: true, ...student }
  return { inr: Math.max(f.minimumInr, stages[stages.length - 1].inr), exact: false, ...student }
}

export function fareText(
  fares: Fare[],
  operator: Operator,
  stopsRidden?: number,
): { fare: string; student?: string } | undefined {
  const q = quoteFare(fares, operator, stopsRidden)
  if (!q) return undefined
  const lang = getLang()
  const fare = t(q.exact ? 'fareExact' : 'fareFrom', { inr: number(q.inr, lang) })
  return q.studentPct
    ? { fare, student: t('studentOff', { pct: number(q.studentPct, lang), note: q.studentNote }).trim() }
    : { fare }
}
