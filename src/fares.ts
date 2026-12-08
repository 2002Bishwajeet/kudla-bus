// Fare display rules (docs/SPEC.md → Fares): "from ₹X" per operator until a conductor's stage table is
// collected; an exact fare only from collected stages. Student concession as a percentage, never a computed amount.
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
  const num = new Intl.NumberFormat(getLang())
  const fare = t(q.exact ? 'fareExact' : 'fareFrom', { inr: num.format(q.inr) })
  return q.studentPct
    ? { fare, student: t('studentOff', { pct: num.format(q.studentPct), note: q.studentNote }).trim() }
    : { fare }
}
