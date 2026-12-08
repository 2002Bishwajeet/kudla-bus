// Routes from the published sources, before stop matching (docs/SPEC.md → Data pipeline → Merge rules 2–4).
// MangaluruBus is the primary source (#83): its numbers and stop orders win, and the buses carry the old numbers, so
// Wikipedia's renumbering is dropped. Wikipedia and the CSV only add the routes MangaluruBus lacks.
import type { Operator, Route } from '../../src/types';
import { PATHS, type MbusSnapshot } from '../fetch-mangalurubus';
import { jaroWinkler } from './jaro-winkler';
import { FUZZY_MIN } from './match';
import { cleanNumber, type CsvRoute, type WikiRoute } from './parse';

/** headwayText for routes whose source publishes no frequency (the CSV, KSRTC entries without one). */
export const UNKNOWN_HEADWAY = 'Unknown';
/** A Wikipedia or CSV route with this share of its stops in a MangaluruBus route's order is that route (#83). */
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
}

const last = <T>(a: T[]) => a[a.length - 1];
const ends = (d: Draft) => `${d.names[0]} → ${last(d.names)}`;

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
  const sameEnds = (a: string[], b: string[]) => (sameKey(a[0], b[0]) && sameKey(last(a), last(b))) || (sameKey(a[0], last(b)) && sameKey(last(a), b[0]));
  /** How many of a's stops b visits in the same order: their longest common subsequence. */
  const inOrder = (a: string[], b: string[]) => {
    let prev: number[] = new Array(b.length + 1).fill(0);
    for (const x of a) {
      const row = [0];
      for (let j = 1; j <= b.length; j++) row[j] = sameKey(x, b[j - 1]) ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
      prev = row;
    }
    return prev[b.length];
  };
  /** Same ends, or SAME_ROUTE_SHARE of `other`'s stops in `mb`'s order, either way round. */
  const sameRoute = (other: string[], mb: string[]) =>
    sameEnds(other, mb) || Math.max(inOrder(other, mb), inOrder(other, [...mb].reverse())) >= SAME_ROUTE_SHARE * other.length;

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

  // Merge rules 2–4: a Wikipedia route takes the first CSV sequence that confirms, else it is built from
  // start → via → end, under its old number where it has one; CSV routes whose number is no Wikipedia old number follow.
  const joined = new Map<WikiRoute, CsvRoute>();
  const secondary: Draft[] = [];
  for (const w of wiki) {
    const c = sameNumber(w).find((x) => orient(x, w));
    if (c) joined.set(w, c);
    const number = w.oldNumber ?? w.number;
    secondary.push({
      label: `${number} (Wikipedia ${w.number}${w.oldNumber ? `, old ${w.oldNumber}` : ''}${c ? ` + CSV row ${c.id}` : ''})`,
      number,
      numberConfidence: 'old',
      operator: 'private',
      names: c ? orient(c, w)! : [w.start, ...w.via, w.end],
      headwayText: w.headwayText,
      ...(w.headwayMin ? { headwayMin: w.headwayMin } : {}),
      oneWay: false,
      searchNumbers: w.number === number ? [] : [w.number],
    });
  }
  const usedCsv = new Set(joined.values());
  const oldNumbers = new Set(wiki.map((w) => w.oldNumber));
  // Pairs that share a number but not their endpoints, unless both sides found a confirmed partner elsewhere.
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
  for (const c of csvOnly)
    secondary.push({ label: `${c.busNumber} (CSV row ${c.id})`, number: c.busNumber, numberConfidence: 'old', operator: 'private', names: c.stops, headwayText: UNKNOWN_HEADWAY, oneWay: false, searchNumbers: [] });

  // #83: a secondary route that is a MangaluruBus route merges into it, lending Wikipedia's frequency and new number
  // when both sides use the same number; one whose number is a different MangaluruBus route is left out.
  const keys = (d: Draft) => d.names.map(key);
  const primaryKeys = primary.map(keys);
  const comparison: Comparison = { mbusOnly: [], kept: [], differ: [], taken: [] };
  const matched = new Set<Draft>();
  const kept: Draft[] = [];
  for (const d of secondary) {
    const k = keys(d);
    const same = primary.filter((_, i) => sameRoute(k, primaryKeys[i]));
    const into = same.find((p) => p.number === d.number) ?? same[0];
    if (into) {
      for (const p of same) matched.add(p);
      if (into.number === d.number) {
        if (into.headwayText === UNKNOWN_HEADWAY) Object.assign(into, { headwayText: d.headwayText }, d.headwayMin ? { headwayMin: d.headwayMin } : {});
        into.searchNumbers.push(...d.searchNumbers.filter((n) => !into.searchNumbers.includes(n)));
      }
      const differs = [into.number !== d.number && 'number', !sameEnds(k, keys(into)) && 'ends'].filter(Boolean).join(', ');
      if (differs) comparison.differ.push({ mbus: `${into.number}: ${ends(into)}`, other: `${d.label}: ${ends(d)}`, differs });
      continue;
    }
    const clash = primary.find((p) => p.number === d.number);
    if (clash) comparison.taken.push({ other: `${d.label}: ${ends(d)}`, mbus: `${clash.number}: ${ends(clash)}` });
    else {
      kept.push(d);
      comparison.kept.push(`${d.label}: ${ends(d)}`);
    }
  }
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
  };
}
