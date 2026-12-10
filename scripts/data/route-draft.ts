import type { Operator, Route } from '../../src/types';

/** headwayText for routes whose source publishes no frequency (the CSV, KSRTC entries without one). */
export const UNKNOWN_HEADWAY = 'Unknown';

export interface Draft {
  label: string;
  number: string;
  numberConfidence: Route['numberConfidence'];
  operator: Operator;
  names: string[];
  headwayText: string;
  headwayMin?: number;
  oneWay: boolean;
  /** Wikipedia's new numbers for it: searchable where no route carries them as its number. */
  searchNumbers: string[];
  /** The Wikipedia rows its frequency came from. */
  frequencyFrom?: string;
  /** Its frequency is from a shorter trip of the same bus: a row with its old number and both ends on it (#141). */
  shorterTrip?: boolean;
  /** The frequency Wikipedia's old number alone gave it, where that differs (the rule before #141). */
  byNumber?: Pick<Draft, 'headwayText' | 'headwayMin' | 'frequencyFrom'>;
  blog?: true;
}

export const last = <T>(a: T[]) => a[a.length - 1];
export type Fit = { d: Draft; p: Draft; fit: number[] };
const byFit = (a: Fit, b: Fit) => b.fit[0] - a.fit[0] || b.fit[1] - a.fit[1] || b.fit[2] - a.fit[2];
export const best = (fits: Fit[]) => fits.sort(byFit).filter((f, _, [top]) => byFit(f, top) === 0);
export const ends = (d: Pick<Draft, 'names'>) => `${d.names[0]} → ${last(d.names)}`;

export type Same<T> = (a: T, b: T) => boolean;
export const equal = <T>(a: T, b: T) => a === b;

export const sameEnds = <T>(a: T[], b: T[], same: Same<T> = equal) =>
  (same(a[0], b[0]) && same(last(a), last(b))) || (same(a[0], last(b)) && same(last(a), b[0]));

/** Route numbers are identities, letters included (#284): a lower-priority route joins one of `shown` only under its exact number. */
export const joinByNumber = <T extends { number: string }>(lower: T[], shown: Set<string>) => ({
  joined: lower.filter((r) => shown.has(r.number)),
  own: lower.filter((r) => !shown.has(r.number)),
});
