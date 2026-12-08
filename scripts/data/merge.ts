// Merge data/raw/ and data/manual/ into network.json plus the facts for report.md (docs/SPEC.md → Data pipeline).
import { haversine, type LatLon } from '../../src/routing/geo';
import { normalise } from '../../src/routing/normalise';
import { buildSearchIndex, type SearchEntry } from '../../src/routing/search';
import type { Departures, Fare, Network, Operator, Place, Route, Stop } from '../../src/types';
import type { SlimElement } from '../fetch-raw';
import { jaroWinkler } from './jaro-winkler';
import { createMatcher, FUZZY_MIN, isLandmark, SAME_STOP_M, TIERS, type Aliases, type ManualStop, type Match, type Tier } from './match';
import { parseCsv, parseWikipedia, type CsvRoute, type WikiRoute } from './parse';
import { snapStops } from './snap';

/** Consecutive stops farther apart than this are a likely wrong match (spec → Testing → Data validation). */
export const MAX_HOP_M = 5000;
export const NEAR_STOP_M = 800;
/** headwayText for routes whose source publishes no frequency (the CSV, KSRTC entries without one). */
export const UNKNOWN_HEADWAY = 'Unknown';
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface ManualRoute {
  /** The route number, or KSRTC's destination name when it has none; kept as written. */
  number: string;
  stops: string[];
  source: string;
  headwayText?: string;
  headwayMin?: number;
  oneWay?: boolean;
}
export type Timing = Departures & { routeId: string };
/** A stops.json entry without coordinates: a stop name no OSM feature carries, waiting for a hand-collected location. */
export interface UnlocatedStop {
  name: string;
  comment?: string;
}
/** A rider's or a board's word on a route; see data/manual/README.md. */
export type Correction = { source: string; date: string } & (
  | { type: 'addRoute'; number: string; stopIds: string[]; operator?: Operator }
  | { type: 'replaceStops'; routeId: string; stopIds: string[] }
  | { type: 'renumber'; routeId: string; number: string }
  | { type: 'discontinue'; routeId: string }
);
export interface ManualData {
  aliases: Aliases;
  stops: (ManualStop | UnlocatedStop)[];
  ksrtc: ManualRoute[];
  corrections: Correction[];
  timings: Timing[];
  fares: Fare[];
}
export interface RawData {
  wikipedia: string;
  csv: string;
  overpass: { elements: SlimElement[] };
  manifest: { sources: Network['sources'] };
}

export interface Report {
  version: string;
  counts: Record<string, number>;
  /** Located stop names and the route-stop references they cover, per matching tier. */
  tiers: { tier: Tier; names: number; routes: number }[];
  /** Names with no coordinates (ambiguous ones included), most routes first, minus those in handCollect. */
  unmatched: { name: string; spellings: string[]; routes: number; ambiguous: boolean }[];
  /** Unmatched names that stops.json lists without coordinates. */
  handCollect: { name: string; routes: number }[];
  ambiguous: { name: string; routes: number; candidates: string[] }[];
  fuzzy: { name: string; routes: number; osm: string[] }[];
  unconfirmed: { wiki: string; csv: string }[];
  wrongMatches: { route: string; stop: string; km: number }[];
  /** Stops moved onto a real bus stop, platform or bus station (#76). */
  snaps: { name: string; routes: number; from: string; to: string; metres: number; reason: string }[];
  approx: { name: string; routes: number; from: string }[];
  dropped: { route: string; matched: number; total: number }[];
  partial: { route: string; missing: string[] }[];
}

interface Draft {
  label: string;
  number: string;
  oldNumber?: string;
  numberConfidence: Route['numberConfidence'];
  operator: Operator;
  names: string[];
  headwayText: string;
  headwayMin?: number;
  oneWay: boolean;
}

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const last = <T>(a: T[]) => a[a.length - 1];
export const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
function claim(taken: Set<string>, base: string): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}
const osmLabel = (e: SlimElement) => {
  const name = e.tags.name ?? e.tags['name:en'];
  return `${e.type} ${e.id}${name ? ` "${name}"` : ''} (${e.lat?.toFixed(4)}, ${e.lon?.toFixed(4)})`;
};

/** Indexes of the longest in-order run of points whose consecutive hops are all ≤ MAX_HOP_M. */
export function longestChain(pts: LatLon[]): number[] {
  const len = pts.map(() => 1);
  const prev = pts.map(() => -1);
  for (let i = 0; i < pts.length; i++)
    for (let j = 0; j < i; j++)
      if (len[j] + 1 > len[i] && haversine(pts[j], pts[i]) <= MAX_HOP_M) [len[i], prev[i]] = [len[j] + 1, j];
  let end = 0;
  for (let i = 1; i < len.length; i++) if (len[i] > len[end]) end = i;
  const out: number[] = [];
  for (let i = pts.length ? end : -1; i >= 0; i = prev[i]) out.unshift(i);
  return out;
}

export function buildNetwork(raw: RawData, manual: ManualData): { network: Network; report: Report } {
  const wiki = parseWikipedia(raw.wikipedia);
  const csv = parseCsv(raw.csv);
  const matcher = createMatcher(raw.overpass.elements, manual.aliases, manual.stops.filter((s): s is ManualStop => 'lat' in s));
  const { key } = matcher;
  const unlocated = new Set(manual.stops.filter((s) => !('lat' in s)).map((s) => key(s.name)));

  // Merge rule 3: endpoints "roughly match" when the shorter name is a run of words in the longer one ("Mukka" in
  // "NITK Mukka", "J.M. Road" in "Bajal J M Road"), or when the names are close ignoring spaces ("Eliyar Padavu").
  const sameName = (a: string, b: string) => {
    const [x, y] = [key(a), key(b)].sort((p, q) => p.length - q.length);
    const n = x.split(' ').length;
    const yw = y.split(' ');
    for (let i = 0; i + n <= yw.length; i++) if (jaroWinkler(x, yw.slice(i, i + n).join(' ')) >= FUZZY_MIN) return true;
    return jaroWinkler(x.replace(/ /g, ''), y.replace(/ /g, '')) >= FUZZY_MIN;
  };
  /** The CSV stops in Wikipedia's start → end direction, or undefined when the endpoints do not match. */
  const orient = (c: CsvRoute, w: WikiRoute) => {
    const [first, end] = [c.stops[0], last(c.stops)];
    if (sameName(first, w.start) && sameName(end, w.end)) return c.stops;
    if (sameName(first, w.end) && sameName(end, w.start)) return [...c.stops].reverse();
    return undefined;
  };
  const sameNumber = (w: WikiRoute) => csv.filter((c) => c.busNumber === w.oldNumber);

  // Merge rules 2–5: a Wikipedia route takes the first CSV sequence that confirms, else it is built from
  // start → via → end; CSV routes whose number is no Wikipedia old number stay as "old"; KSRTC comes from ksrtc.json.
  const joined = new Map<WikiRoute, CsvRoute>();
  const drafts: Draft[] = [];
  for (const w of wiki) {
    const c = sameNumber(w).find((x) => orient(x, w));
    if (c) joined.set(w, c);
    drafts.push({
      label: `${w.number} (Wikipedia${w.oldNumber ? `, old ${w.oldNumber}` : ''}${c ? ` + CSV row ${c.id}` : ''})`,
      number: w.number,
      ...(w.oldNumber ? { oldNumber: w.oldNumber } : {}),
      numberConfidence: 'current',
      operator: 'private',
      names: c ? orient(c, w)! : [w.start, ...w.via, w.end],
      headwayText: w.headwayText,
      ...(w.headwayMin ? { headwayMin: w.headwayMin } : {}),
      oneWay: false,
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
  for (const c of csv) {
    if (oldNumbers.has(c.busNumber)) continue;
    drafts.push({ label: `${c.busNumber} (CSV row ${c.id})`, number: c.busNumber, numberConfidence: 'old', operator: 'private', names: c.stops, headwayText: UNKNOWN_HEADWAY, oneWay: false });
  }
  for (const k of manual.ksrtc) {
    drafts.push({
      label: `${k.number} (ksrtc.json)`,
      number: k.number,
      numberConfidence: 'current',
      operator: 'ksrtc',
      names: k.stops,
      headwayText: k.headwayText ?? UNKNOWN_HEADWAY,
      ...(k.headwayMin ? { headwayMin: k.headwayMin } : {}),
      oneWay: !!k.oneWay,
    });
  }
  // Identical drafts (two Wikipedia rows joined to one CSV row, repeated CSV rows) become one route.
  const signatures = new Set<string>();
  const unique = drafts.filter((d) => {
    const signature = [d.number, d.operator, d.numberConfidence, ...d.names].join('|');
    return !signatures.has(signature) && !!signatures.add(signature);
  });

  // Stop matching: one lookup per normalised name; names that land on the same OSM feature(s) become one stop.
  const spellings = new Map<string, Map<string, number>>(); // key → raw spelling → routes using it
  const routesUsing = new Map<string, number>();
  for (const d of unique) {
    for (const rawName of new Set(d.names)) {
      const s = spellings.get(key(rawName)) ?? new Map<string, number>();
      spellings.set(key(rawName), s.set(rawName, (s.get(rawName) ?? 0) + 1));
    }
    for (const k of new Set(d.names.map(key))) routesUsing.set(k, (routesUsing.get(k) ?? 0) + 1);
  }
  const keys = Array.from(spellings.keys()).sort(byText);
  const matches = new Map(keys.map((k) => [k, matcher.match(k, Array.from(spellings.get(k)!.keys()))]));
  const commonest = (ks: string[]) =>
    ks
      .flatMap((k) => Array.from(spellings.get(k)!))
      .sort((a, b) => b[1] - a[1] || byText(a[0], b[0]))
      .map(([n]) => n);

  type Matched = Extract<Match, { kind: 'matched' }>;
  const groups = new Map<string, { m: Matched; keys: string[] }>();
  for (const [k, m] of matches) {
    if (m.kind !== 'matched') continue;
    const identity = m.manual ? `manual ${m.manual.name}` : m.elements.map((e) => `${e.type}/${e.id}`).join(',');
    const g = groups.get(identity) ?? { m, keys: [] };
    g.keys.push(k);
    groups.set(identity, g);
  }
  const takenStops = new Set<string>();
  const stopIdByKey = new Map<string, string>();
  const groupOf = new Map<string, { m: Matched; keys: string[] }>();
  const allStops: Stop[] = Array.from(groups.values())
    .map((g) => ({ ...g, names: commonest(g.keys) }))
    .map((g) => ({ ...g, en: g.m.manual?.name ?? g.names[0] }))
    .sort((a, b) => byText(a.en, b.en) || byText(a.keys[0], b.keys[0]))
    .map(({ m, keys: ks, names, en }) => {
      const id = claim(takenStops, slug(en));
      for (const k of ks) stopIdByKey.set(k, id);
      groupOf.set(id, { m, keys: ks });
      const tag = (t: string) => m.elements.find((e) => e.tags[t])?.tags[t];
      const [kn, hi] = [tag('name:kn'), tag('name:hi')];
      // OSM spellings first, so "Someshwara" wins over the source's "SOMESHWARA".
      const seen = new Set([normalise(en)]);
      const aliases = [...m.elements.map((e) => e.tags.name ?? ''), ...names]
        .filter((n) => n && !seen.has(normalise(n)) && seen.add(normalise(n)))
        .sort(byText);
      return { id, name: { en, ...(kn ? { kn } : {}), ...(hi ? { hi } : {}) }, lat: round5(m.lat), lon: round5(m.lon), aliases };
    });
  const stopById = new Map(allStops.map((s) => [s.id, s]));

  // Routes: matched stops in order; drop the stops a > 5 km hop marks as wrong; a route needs ≥ 2 stops.
  const wrongMatches: Report['wrongMatches'] = [];
  const dropped: Report['dropped'] = [];
  const partial: Report['partial'] = [];
  const dedupe = (ids: string[]) => ids.filter((id, i) => id !== ids[i - 1]);
  const unlocatedRuns = (names: string[], stopIds: string[]) => {
    const runs: NonNullable<Route['missing']> = [];
    let at = -1;
    for (const n of names) {
      const id = stopIdByKey.get(key(n));
      if (id) {
        const j = stopIds.indexOf(id, at + 1);
        if (j >= 0) at = j;
        continue;
      }
      const name = commonest([key(n)])[0];
      const run = last(runs);
      if (run?.after !== at) runs.push({ after: at, names: [name] });
      else if (!run.names.includes(name)) run.names.push(name);
    }
    return runs;
  };
  const takenRoutes = new Set<string>();
  const routeNames = new Map<Route, string[]>();
  let routes: Route[] = [];
  for (const d of unique) {
    const matchedIds = dedupe(d.names.map((n) => stopIdByKey.get(key(n))).filter((id): id is string => !!id));
    const pts = matchedIds.map((id) => stopById.get(id)!);
    const chain = longestChain(pts);
    pts.forEach((p, i) => {
      if (chain.includes(i)) return;
      const hops = [pts[i - 1], pts[i + 1]].filter(Boolean).map((q) => haversine(p, q));
      wrongMatches.push({ route: d.label, stop: p.name.en, km: Math.round(Math.min(...hops) / 100) / 10 });
    });
    const stopIds = dedupe(chain.map((i) => matchedIds[i]));
    if (stopIds.length < 2) {
      dropped.push({ route: d.label, matched: stopIds.length, total: d.names.length });
      continue;
    }
    const missing = Array.from(new Set(d.names.filter((n) => !stopIdByKey.has(key(n)))));
    if (missing.length) partial.push({ route: d.label, missing });
    const route: Route = {
      id: claim(takenRoutes, slug(d.number)),
      number: d.number,
      ...(d.oldNumber ? { oldNumber: d.oldNumber } : {}),
      numberConfidence: d.numberConfidence,
      operator: d.operator,
      from: stopIds[0],
      to: last(stopIds),
      stopIds,
      ...(d.headwayMin ? { headwayMin: d.headwayMin } : {}),
      headwayText: d.headwayText,
      oneWay: d.oneWay,
    };
    routes.push(route);
    routeNames.set(route, d.names);
  }

  for (const { routeId, ...dep } of manual.timings) {
    const r = routes.find((x) => x.id === routeId);
    if (!r) throw new Error(`timings.json: no route "${routeId}"`);
    (r.departures ??= []).push({ ...dep, times: [...dep.times].sort() });
  }
  // Merge rule 6: corrections.json last.
  for (const c of manual.corrections) {
    const what = `corrections.json: ${c.type} ${c.type === 'addRoute' ? c.number : c.routeId}`;
    if (!c.source?.trim() || !ISO_DATE.test(c.date ?? '')) throw new Error(`${what} needs a source and a date (YYYY-MM-DD)`);
    if (c.type === 'addRoute') {
      const { number, stopIds, operator = 'private' } = c;
      const route: Route = { id: claim(takenRoutes, slug(number)), number, numberConfidence: 'current', operator, from: stopIds[0], to: last(stopIds), stopIds, headwayText: UNKNOWN_HEADWAY, oneWay: false };
      routes.push(route);
      routeNames.set(route, []);
      continue;
    }
    const r = routes.find((x) => x.id === c.routeId);
    if (!r) throw new Error(`${what}: no such route`);
    if (c.type === 'discontinue') routes = routes.filter((x) => x !== r);
    else if (c.type === 'renumber') Object.assign(r, { number: c.number, numberConfidence: 'current' });
    else if (c.type === 'replaceStops') Object.assign(r, { stopIds: c.stopIds, from: c.stopIds[0], to: last(c.stopIds) });
    else throw new Error(`${what}: unknown type`);
  }
  for (const r of routes) {
    const gaps = unlocatedRuns(routeNames.get(r)!, r.stopIds);
    if (gaps.length) r.missing = gaps;
  }

  const used = new Set(routes.flatMap((r) => r.stopIds));
  const stops = allStops.filter((s) => used.has(s.id));

  const onStop = (id: string) => {
    const { m } = groupOf.get(id)!;
    return !m.approx && (!m.manual || !!m.manual.exact);
  };
  const snapStopInput = stops.map((s) => ({ id: s.id, lat: s.lat, lon: s.lon, keys: groupOf.get(s.id)!.keys, exact: onStop(s.id) }));
  const snapOf = new Map(snapStops(snapStopInput, routes, raw.overpass.elements, key, MAX_HOP_M).map((x) => [x.stopId, x]));
  for (const s of stops) {
    const snap = snapOf.get(s.id);
    if (snap) Object.assign(s, { lat: round5(snap.el.lat), lon: round5(snap.el.lon) });
    else if (!onStop(s.id)) s.approx = true;
  }

  // Places: named landmarks and place names within 800 m of a stop, minus the features already used as stops.
  const usedElements = new Set(Array.from(groups.values()).flatMap((g) => g.m.elements));
  const placeTags: Record<string, string>[] = [];
  const places: Place[] = [];
  const candidates = raw.overpass.elements
    .filter((e) => e.lat !== undefined && e.lon !== undefined && e.tags.name && (e.tags.place || isLandmark(e.tags)) && !usedElements.has(e))
    .sort((a, b) => byText(a.tags.name, b.tags.name) || a.lat! - b.lat! || a.lon! - b.lon!);
  for (const e of candidates) {
    const p = { lat: e.lat!, lon: e.lon! };
    const near = stops
      .map((s) => ({ id: s.id, d: haversine(p, s) }))
      .filter((x) => x.d <= NEAR_STOP_M)
      .sort((a, b) => a.d - b.d || byText(a.id, b.id));
    if (!near.length || places.some((q) => normalise(q.name) === normalise(e.tags.name) && haversine(p, q) <= SAME_STOP_M)) continue;
    places.push({ name: e.tags.name, lat: round5(p.lat), lon: round5(p.lon), nearStopIds: near.map((x) => x.id) });
    placeTags.push(e.tags);
  }

  // Search entries: place ids are their index in `places`.
  const entries: SearchEntry[] = [
    ...stops.map((s): SearchEntry => ({ kind: 'stop', id: s.id, names: [s.name.en, s.name.kn ?? '', s.name.hi ?? '', ...s.aliases] })),
    ...places.map((p, i): SearchEntry => ({ kind: 'place', id: String(i), names: [p.name, placeTags[i]['name:kn'] ?? '', placeTags[i]['name:hi'] ?? ''] })),
    ...routes.map((r): SearchEntry => ({ kind: 'route', id: r.id, names: [r.number] })),
  ];

  const version = raw.manifest.sources
    .map((s) => s.fetched)
    .sort(byText)
    .pop()!;
  const network: Network = {
    version,
    sources: raw.manifest.sources.map(({ name, url, licence, fetched }) => ({ name, url, licence, fetched })),
    stops,
    routes,
    fares: manual.fares,
    places,
    searchIndex: buildSearchIndex(entries),
  };

  const byImpact = <T extends { routes: number; name: string }>(xs: T[]) => xs.sort((a, b) => b.routes - a.routes || byText(a.name, b.name));
  const named = (k: string) => ({ name: commonest([k])[0], routes: routesUsing.get(k)! });
  const refs = (ks: string[]) => ks.reduce((n, k) => n + routesUsing.get(k)!, 0);
  const located = keys.filter((k) => matches.get(k)!.kind === 'matched');
  const matchedBy = (k: string) => matches.get(k) as Matched;
  const unmatchedKeys = keys.filter((k) => matches.get(k)!.kind !== 'matched');
  const unmatched = byImpact(
    unmatchedKeys.filter((k) => !unlocated.has(k)).map((k) => ({ ...named(k), spellings: commonest([k]), ambiguous: matches.get(k)!.kind === 'ambiguous' })),
  );
  const csvUnused = csv.filter((c) => oldNumbers.has(c.busNumber) && !usedCsv.has(c));
  const locatedRefs = routes.flatMap((r) => Array.from(new Set(routeNames.get(r)!.map(key))).map((k) => stopIdByKey.get(k) ?? '').filter((id) => r.stopIds.includes(id)));
  const routesAt = (id: string) => routes.filter((r) => r.stopIds.includes(id)).length;
  const origin = (id: string) => {
    const { m } = groupOf.get(id)!;
    return `${m.tier}: ${m.manual ? m.manual.source : m.elements.map(osmLabel).join('; ')}`;
  };
  const report: Report = {
    version,
    counts: {
      wikipediaRows: wiki.length,
      csvRows: csv.length,
      ksrtcRoutes: manual.ksrtc.length,
      joined: joined.size,
      csvOld: csv.length - usedCsv.size - csvUnused.length,
      csvUnconfirmed: csvUnused.filter((c) => !confirmsSome(c)).length,
      csvSpare: csvUnused.filter(confirmsSome).length,
      duplicates: drafts.length - unique.length,
      routesOut: routes.length,
      ksrtcRoutesOut: routes.filter((r) => r.operator === 'ksrtc').length,
      routesDropped: dropped.length,
      routesPartial: partial.length,
      stopNames: keys.length,
      stopNamesMatched: located.length,
      stopNamesAmbiguous: keys.filter((k) => matches.get(k)!.kind === 'ambiguous').length,
      stopNamesApprox: located.filter((k) => matchedBy(k).approx).length,
      stopRefs: refs(keys),
      stopRefsMatched: refs(located),
      stopRefsLocated: locatedRefs.length,
      stopRefsOnStopByName: locatedRefs.filter((id) => onStop(id) && !groupOf.get(id)!.m.manual).length,
      stopRefsOnStopBefore: locatedRefs.filter(onStop).length,
      stopRefsOnStop: locatedRefs.filter((id) => onStop(id) || snapOf.has(id)).length,
      routesFiveStops: routes.filter((r) => r.stopIds.length >= 5).length,
      stopsOut: stops.length,
      placesOut: places.length,
    },
    tiers: TIERS.map((tier) => {
      const ks = located.filter((k) => matchedBy(k).tier === tier);
      return { tier, names: ks.length, routes: refs(ks) };
    }),
    unmatched,
    handCollect: byImpact(unmatchedKeys.filter((k) => unlocated.has(k)).map(named)),
    ambiguous: byImpact(
      keys.flatMap((k) => {
        const m = matches.get(k)!;
        return m.kind === 'ambiguous' ? [{ ...named(k), candidates: m.elements.map(osmLabel) }] : [];
      }),
    ),
    fuzzy: byImpact(
      keys.flatMap((k) => {
        const m = matches.get(k)!;
        return m.kind === 'matched' && m.tier.startsWith('fuzzy') ? [{ ...named(k), osm: m.elements.map(osmLabel) }] : [];
      }),
    ),
    unconfirmed,
    wrongMatches,
    dropped,
    partial,
    snaps: byImpact(
      stops.flatMap((s) => {
        const snap = snapOf.get(s.id);
        if (!snap) return [];
        const reason = snap.reason === 'name' ? 'same name' : `nearest on its routes, ${Math.round(snap.corridorM)} m off the line`;
        return [{ name: s.name.en, routes: routesAt(s.id), from: origin(s.id), to: osmLabel(snap.el), metres: Math.round(snap.metres), reason }];
      }),
    ),
    approx: byImpact(stops.filter((s) => s.approx).map((s) => ({ name: s.name.en, routes: routesAt(s.id), from: origin(s.id) }))),
  };
  return { network, report };
}
