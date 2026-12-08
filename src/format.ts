import { t, type Lang } from './i18n/t'
import type { Stop } from './types'

const unit = (n: number, u: string, lang: Lang, digits = 0): string =>
  new Intl.NumberFormat(lang, {
    style: 'unit',
    unit: u,
    unitDisplay: 'short',
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(n)

/** Metres under 1 km (rounded to 10 m), else km with one decimal. */
export function distance(m: number, lang: Lang): string {
  const r = Math.round(m / 10) * 10
  return r < 1000 ? unit(r, 'meter', lang) : unit(m / 1000, 'kilometer', lang, 1)
}

/** Reads "about" before the distance when the stop's location is approximate. */
export const stopDistance = (stop: Pick<Stop, 'approx'>, m: number, lang: Lang): string =>
  stop.approx ? t('distance.about', { distance: distance(m, lang) }) : distance(m, lang)

export const walkMinutes = (m: number): number => Math.ceil(m / 75)

export const minutes = (min: number, lang: Lang): string => unit(Math.round(min), 'minute', lang)
