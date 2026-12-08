import { best, ends, last, sameEnds, UNKNOWN_HEADWAY, type Draft, type Fit, type Same, type Sources } from './drafts';

/** What pairing Wikipedia and CSV rows with MangaluruBus routes found. */
export interface Pairing {
  primary: Draft[];
  /** The stop keys of `primary[i]`. */
  primaryKeys: string[][];
  secondary: Draft[];
  /** Secondary drafts numbered by an old number: Wikipedia rows that give one, and CSV rows. */
  hasOldNumber: Set<Draft>;
  kept: Draft[];
  fits: Fit[];
  byNumber: Map<Draft, Draft>;
  takenBy: Map<Draft, Draft>;
  key: (name: string) => string;
  sameKey: Same<string>;
}

const byFrequency = (a: Draft, b: Draft) => (a.headwayMin ?? Infinity) - (b.headwayMin ?? Infinity);
const sameFrequency = (a: Draft, b: Draft) => (a.headwayMin ? a.headwayMin === b.headwayMin : !b.headwayMin && a.headwayText === b.headwayText);
const route = (p: Draft) => `${p.number} (${ends(p)})`;
const labels = (xs: Draft[]) => xs.map((x) => x.label).join(', ');

/** Gives each MangaluruBus route the frequency of the Wikipedia rows that are it (#141); returns the rows no route took, and why. */
export function assignFrequencies({ primary, primaryKeys, secondary, hasOldNumber, kept, fits, byNumber, takenBy, key, sameKey }: Pairing): Sources['unusedFrequencies'] {
  const timed = secondary.filter((d) => d.headwayText !== UNKNOWN_HEADWAY);
  const onRoute = (name: string, i: number) => primaryKeys[i].some((x) => sameKey(key(name), x));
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
      Object.assign(p, { headwayText, frequencyFrom: labels(rows) }, headwayMin ? { headwayMin } : {});
      if (own?.every((d) => !sameEnds(d.names.map(key), primaryKeys[i], sameKey))) p.shorterTrip = true;
      for (const d of rows) lent.add(d);
    }
    const n = byNumber.get(p);
    if ((n?.headwayText ?? UNKNOWN_HEADWAY) !== p.headwayText)
      p.byNumber = n ? { headwayText: n.headwayText, ...(n.headwayMin ? { headwayMin: n.headwayMin } : {}), frequencyFrom: n.label } : { headwayText: UNKNOWN_HEADWAY };
  });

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
    return rows.includes(d) ? `${route(p)} matches ${labels(rows.filter((x) => x !== d))} as well` : `${route(p)} matches ${labels(rows)} better`;
  };
  return timed
    .filter((d) => !lent.has(d) && !kept.includes(d))
    .map((d) => ({ row: `${d.label}: ${ends(d)}`, frequency: d.headwayText, why: whyUnused(d) }));
}
