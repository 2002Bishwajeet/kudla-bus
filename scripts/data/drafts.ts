import type { Operator, Route } from '../../src/types';
import { PATHS, type MbusSnapshot } from '../fetch-mangalurubus';
import { jaroWinkler } from './jaro-winkler';
import { FUZZY_MIN } from './match';
import { cleanNumber, type CsvRoute, type WikiRoute } from './parse';

/** headwayText for routes whose source publishes no frequency (the CSV, KSRTC entries without one). */
export const UNKNOWN_HEADWAY = 'Unknown';
/** A route with this share of its stops in another's order is that route: a Wikipedia or CSV route merges into MangaluruBus's (#83), and a monthly refresh reports a renumbering. */
export const SAME_ROUTE_SHARE = 0.7;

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
}

export interface Comparison {
  /** MangaluruBus routes no Wikipedia or CSV route matched. */
  mbusOnly: string[];
  /** Wikipedia and CSV routes MangaluruBus lacks: kept, with numberConfidence "old". */
  kept: string[];
  /** The same route in both, under a different number or between different ends; MangaluruBus's is kept. */
  differ: { mbus: string; other: string; differs: string }[];
  /** Wikipedia and CSV routes left out: their number is a different MangaluruBus route. */
  taken: { other: string; mbus: string }[];
}

export interface Sources {
  drafts: Draft[];
  counts: Record<string, number>;
  unconfirmed: { wiki: string; csv: string }[];
  comparison: Comparison;
  /** Wikipedia rows whose frequency no route took, and why. */
  unusedFrequencies: { row: string; frequency: string; why: string }[];
}

export const last = <T>(a: T[]) => a[a.length - 1];
type Fit = { d: Draft; p: Draft; fit: number[] };
const byFit = (a: Fit, b: Fit) => b.fit[0] - a.fit[0] || b.fit[1] - a.fit[1] || b.fit[2] - a.fit[2];
const best = (fits: Fit[]) => fits.sort(byFit).filter((f, _, [top]) => byFit(f, top) === 0);
const ends = (d: Draft) => `${d.names[0]} → ${last(d.names)}`;

type Same<T> = (a: T, b: T) => boolean;
const equal = <T>(a: T, b: T) => a === b;

export const sameEnds = <T>(a: T[], b: T[], same: Same<T> = equal) =>
  (same(a[0], b[0]) && same(last(a), last(b))) || (same(a[0], last(b)) && same(last(a), b[0]));

function longestCommonRun<T>(a: T[], b: T[], same: Same<T>): number {
  let prev: number[] = new Array(b.length + 1).fill(0);
  for (const x of a) {
    const row = [0];
    for (let j = 1; j <= b.length; j++) row[j] = same(x, b[j - 1]) ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
    prev = row;
  }
  return prev[b.length];
}

/** The share of `a`'s stops that `b` visits in the same order, either way round. */
export const shareInOrder = <T>(a: T[], b: T[], same: Same<T> = equal) =>
  Math.max(longestCommonRun(a, b, same), longestCommonRun(a, [...b].reverse(), same)) / a.length;

/** Stop id sequences of one route, whatever its number: the same ends and SAME_ROUTE_SHARE of `a` in order. */
export const sameRoute = (a: string[], b: string[]) => sameEnds(a, b) && shareInOrder(a, b) >= SAME_ROUTE_SHARE;

/**
 * Merge rule 3: names "roughly match" when the shorter is a run of words in the longer ("Mukka" in "NITK Mukka",
 * "J.M. Road" in "Bajal J M Road"), or when they are close ignoring spaces ("Eliyar Padavu").
 */
function roughlySame(a: string, b: string): boolean {
  const [x, y] = [a, b].sort((p, q) => p.length - q.length);
  const n = x.split(' ').length;
  const yw = y.split(' ');
  let same = jaroWinkler(x.replace(/ /g, ''), y.replace(/ /g, '')) >= FUZZY_MIN;
  for (let i = 0; !same && i + n <= yw.length; i++) same = jaroWinkler(x, yw.slice(i, i + n).join(' ')) >= FUZZY_MIN;
  return same;
}

export function sourceDrafts(wiki: WikiRoute[], csv: CsvRoute[], mbus: MbusSnapshot, key: (name: string) => string): Sources {
  const memo = new Map<string, Map<string, boolean>>();
  const sameKey = (a: string, b: string) => {
    let known = memo.get(a);
    if (!known) memo.set(a, (known = new Map()));
    let same = known.get(b);
    if (same === undefined) known.set(b, (same = roughlySame(a, b)));
    return same;
  };
  const sameName = (a: string, b: string) => sameKey(key(a), key(b));

  const place = new Map(mbus.places.map((p) => [p.id, p.name]));
  const primary = mbus.routes.map(
    (r): Draft => ({
      label: `${cleanNumber(r.name)} (MangaluruBus)`,
      number: cleanNumber(r.name),
      numberConfidence: 'current',
      operator: r.govt ? 'ksrtc' : 'private',
      names: r.placeIds.map((id) => place.get(id)!),
      headwayText: UNKNOWN_HEADWAY,
      oneWay: r.direction !== 'both',
      searchNumbers: [],
    }),
  );

  /** The CSV stops in Wikipedia's start → end direction, or undefined when the endpoints do not match. */
  const orient = (c: CsvRoute, w: WikiRoute) => {
    const [first, end] = [c.stops[0], last(c.stops)];
    if (sameName(first, w.start) && sameName(end, w.end)) return c.stops;
    if (sameName(first, w.end) && sameName(end, w.start)) return [...c.stops].reverse();
    return undefined;
  };
  const sameNumber = (w: WikiRoute) => csv.filter((c) => c.busNumber === w.oldNumber);

  const joined = new Map<WikiRoute, CsvRoute>();
  const secondary: Draft[] = [];
  const hasOldNumber = new Set<Draft>();
  for (const w of wiki) {
    const c = sameNumber(w).find((x) => orient(x, w));
    if (c) joined.set(w, c);
    const number = w.oldNumber ?? w.number;
    const draft: Draft = {
      label: `${number} (Wikipedia ${w.number}${w.oldNumber ? `, old ${w.oldNumber}` : ''}${c ? ` + CSV row ${c.id}` : ''})`,
      number,
      numberConfidence: 'old',
      operator: 'private',
      names: c ? orient(c, w)! : [w.start, ...w.via, w.end],
      headwayText: w.headwayText,
      ...(w.headwayMin ? { headwayMin: w.headwayMin } : {}),
      oneWay: false,
      searchNumbers: w.number === number ? [] : [w.number],
    };
    secondary.push(draft);
    if (w.oldNumber) hasOldNumber.add(draft);
  }
  const usedCsv = new Set(joined.values());
  const oldNumbers = new Set(wiki.map((w) => w.oldNumber));
  const unconfirmed = wiki.flatMap((w) =>
    sameNumber(w)
      .filter((c) => !orient(c, w) && (!joined.has(w) || !usedCsv.has(c)))
      .map((c) => ({
        wiki: `${w.number} (old ${w.oldNumber}): ${w.start} → ${w.end}`,
        csv: `row ${c.id} (${c.busNumber}): ${c.stops[0]} → ${last(c.stops)}`,
      })),
  );
  const confirmsSome = (c: CsvRoute) => wiki.some((w) => w.oldNumber === c.busNumber && orient(c, w));
  const csvOnly = csv.filter((c) => !oldNumbers.has(c.busNumber));
  for (const c of csvOnly) {
    const draft: Draft = { label: `${c.busNumber} (CSV row ${c.id})`, number: c.busNumber, numberConfidence: 'old', operator: 'private', names: c.stops, headwayText: UNKNOWN_HEADWAY, oneWay: false, searchNumbers: [] };
    secondary.push(draft);
    hasOldNumber.add(draft);
  }

  const keys = (d: Draft) => d.names.map(key);
  const primaryKeys = primary.map(keys);
  const comparison: Comparison = { mbusOnly: [], kept: [], differ: [], taken: [] };
  const matched = new Set<Draft>();
  const kept: Draft[] = [];
  const fits: Fit[] = [];
  const byNumber = new Map<Draft, Draft>();
  const takenBy = new Map<Draft, Draft>();
  for (const d of secondary) {
    const k = keys(d);
    const same = primary.flatMap((p, i): Fit[] => {
      const fit = [Number(sameEnds(k, primaryKeys[i], sameKey)), shareInOrder(k, primaryKeys[i], sameKey), Number(hasOldNumber.has(d) && p.number === d.number)];
      return fit[0] || fit[1] >= SAME_ROUTE_SHARE ? [{ d, p, fit }] : [];
    });
    const into = best(same)[0]?.p;
    if (into) {
      for (const { p } of same) matched.add(p);
      const namesake = same.find(({ p }) => p.number === d.number)?.p;
      if (namesake) namesake.searchNumbers.push(...d.searchNumbers.filter((n) => !namesake.searchNumbers.includes(n)));
      if (d.headwayText !== UNKNOWN_HEADWAY) {
        fits.push(...same);
        if (namesake && !byNumber.has(namesake)) byNumber.set(namesake, d);
      }
      const differs = [into.number !== d.number && 'number', !sameEnds(k, keys(into), sameKey) && 'ends'].filter(Boolean).join(', ');
      if (differs) comparison.differ.push({ mbus: `${into.number}: ${ends(into)}`, other: `${d.label}: ${ends(d)}`, differs });
      continue;
    }
    const clash = primary.find((p) => p.number === d.number);
    if (clash) {
      comparison.taken.push({ other: `${d.label}: ${ends(d)}`, mbus: `${clash.number}: ${ends(clash)}` });
      takenBy.set(d, clash);
    } else {
      kept.push(d);
      comparison.kept.push(`${d.label}: ${ends(d)}`);
    }
  }

  const timed = secondary.filter((d) => d.headwayText !== UNKNOWN_HEADWAY);
  const onRoute = (name: string, i: number) => primaryKeys[i].some((x) => sameKey(key(name), x));
  const byFrequency = (a: Draft, b: Draft) => (a.headwayMin ?? Infinity) - (b.headwayMin ?? Infinity);
  const sameFrequency = (a: Draft, b: Draft) => (a.headwayMin ? a.headwayMin === b.headwayMin : !b.headwayMin && a.headwayText === b.headwayText);
  const ownRows = new Map<Draft, Draft[]>();
  const ownRoute = new Map<Draft, Draft>();
  primary.forEach((p, i) => {
    const rows = timed.filter((d) => hasOldNumber.has(d) && d.number === p.number && onRoute(d.names[0], i) && onRoute(last(d.names), i)).sort(byFrequency);
    for (const d of rows) ownRoute.set(d, p);
    if (rows.length) ownRows.set(p, rows.filter((d) => sameFrequency(d, rows[0])));
  });

  const byRoute = fits.filter((f) => !ownRoute.has(f.d));
  const routesOf = (d: Draft) => best(byRoute.filter((f) => f.d === d)).map((f) => f.p);
  const onlyRoute = (d: Draft) => {
    const routes = routesOf(d);
    return routes.length === 1 ? routes[0] : undefined;
  };
  const rowsOf = (p: Draft) => best(byRoute.filter((f) => f.p === p && onlyRoute(f.d) === p)).map((f) => f.d);
  const lent = new Set<Draft>();
  primary.forEach((p, i) => {
    const own = ownRows.get(p);
    const rows = own ?? rowsOf(p);
    if (rows.length && rows.every((d) => sameFrequency(d, rows[0]))) {
      const [{ headwayText, headwayMin }] = rows;
      Object.assign(p, { headwayText, frequencyFrom: rows.map((d) => d.label).join(', ') }, headwayMin ? { headwayMin } : {});
      if (own?.every((d) => !sameEnds(keys(d), primaryKeys[i], sameKey))) p.shorterTrip = true;
      for (const d of rows) lent.add(d);
    }
    const n = byNumber.get(p);
    if ((n?.headwayText ?? UNKNOWN_HEADWAY) !== p.headwayText)
      p.byNumber = n ? { headwayText: n.headwayText, ...(n.headwayMin ? { headwayMin: n.headwayMin } : {}), frequencyFrom: n.label } : { headwayText: UNKNOWN_HEADWAY };
  });
  const route = (p: Draft) => `${p.number} (${ends(p)})`;
  const byOldNumber = (p: Draft) => `${route(p)} takes ${p.frequencyFrom}, its most frequent row by old number`;
  const whyUnused = (d: Draft) => {
    const mine = ownRoute.get(d);
    if (mine) return byOldNumber(mine);
    const clash = takenBy.get(d);
    if (clash) return `left out: its number is MangaluruBus ${route(clash)}`;
    const p = onlyRoute(d);
    if (!p) return `matches ${routesOf(d).map(route).join(' and ')} equally`;
    if (ownRows.has(p)) return byOldNumber(p);
    const rows = rowsOf(p);
    const labels = (xs: Draft[]) => xs.map((x) => x.label).join(', ');
    return rows.includes(d) ? `${route(p)} matches ${labels(rows.filter((x) => x !== d))} as well` : `${route(p)} matches ${labels(rows)} better`;
  };
  const unusedFrequencies = timed
    .filter((d) => !lent.has(d) && !kept.includes(d))
    .map((d) => ({ row: `${d.label}: ${ends(d)}`, frequency: d.headwayText, why: whyUnused(d) }));
  comparison.mbusOnly = primary.filter((p) => !matched.has(p)).map((p) => `${p.number}: ${ends(p)}`);

  const csvUnused = csv.filter((c) => oldNumbers.has(c.busNumber) && !usedCsv.has(c));
  return {
    drafts: [...primary, ...kept],
    counts: {
      mbusRoutes: mbus.routes.length,
      mbusFromSearch: mbus.routes.filter((r) => r.foundBy !== PATHS[0]).length,
      mbusPlaces: mbus.places.length,
      mbusBusStops: mbus.places.filter((p) => p.busStop).length,
      wikipediaRows: wiki.length,
      csvRows: csv.length,
      joined: joined.size,
      csvOnly: csvOnly.length,
      csvUnconfirmed: csvUnused.filter((c) => !confirmsSome(c)).length,
      csvSpare: csvUnused.filter(confirmsSome).length,
      mergedIntoMbus: secondary.length - kept.length - comparison.taken.length,
      numberTaken: comparison.taken.length,
      secondaryKept: kept.length,
    },
    unconfirmed,
    comparison,
    unusedFrequencies,
  };
}
