import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { buildNetwork, longestChain, UNKNOWN_HEADWAY, type Correction, type ManualData, type RawData } from '../../scripts/data/merge';
import type { SlimElement } from '../../scripts/fetch-raw';
import { search } from '../../src/routing/search';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/data/${name}`, import.meta.url), 'utf8');
const node = (id: number, lat: number, lon: number, tags: Record<string, string>): SlimElement => ({ type: 'node', id, lat, lon, tags });

// A toy town on a north–south line: 0.01° of latitude ≈ 1.1 km.
const raw: RawData = {
  wikipedia: fixture('wikipedia.html'),
  csv: fixture('bus-data.csv'),
  overpass: {
    elements: [
      node(1, 12.86, 74.84, { name: 'State Bank', highway: 'bus_stop' }),
      node(2, 12.87, 74.84, { name: 'Ladyhill', 'name:kn': 'ಲೇಡಿಹಿಲ್', place: 'suburb' }),
      node(3, 12.88, 74.84, { name: 'Urva Store', highway: 'bus_stop' }),
      node(4, 12.9, 74.84, { name: 'Surathkal', highway: 'bus_stop' }),
      node(5, 12.9, 74.85, { name: 'Bondel', place: 'village' }),
      node(6, 12.92, 74.84, { name: 'Kaikamba Bus stop', highway: 'bus_stop' }),
      node(7, 12.99, 74.84, { name: 'Kunjathbail Bus stop', highway: 'bus_stop' }),
      node(8, 12.861, 74.841, { name: 'Town Hall', 'name:kn': 'ಪುರಭವನ', amenity: 'townhall' }),
      node(9, 13.05, 74.95, { name: 'Far Fort', historic: 'fort' }),
    ],
  },
  manifest: {
    sources: [
      { name: 'Wikipedia', url: 'https://w', licence: 'CC BY-SA 4.0', fetched: '2026-12-07' },
      { name: 'OSM', url: 'https://o', licence: 'ODbL 1.0', fetched: '2026-12-08' },
    ],
  },
};
const manual: ManualData = {
  aliases: {},
  stops: [],
  ksrtc: [{ number: 'Kaikamba', stops: ['Surathkal', 'Kaikamba'], headwayText: 'Every 30 mins', headwayMin: 30, source: 'test news' }],
  corrections: [],
  timings: [{ routeId: '37a', fromStopId: 'state-bank', times: ['10:40', '06:40'], days: 'daily', source: 'test board', checked: '2026-12-01' }],
  fares: [{ operator: 'private', minimumInr: 13, studentNote: '', source: 'test', checked: '2026-06-13' }],
};

const { network, report } = buildNetwork(raw, manual);
const route = (id: string) => network.routes.find((r) => r.id === id);

describe('buildNetwork', () => {
  test('joins a CSV sequence onto the Wikipedia route whose old number it carries, confirming the endpoints', () => {
    expect(route('37a')).toMatchObject({ number: '37A', oldNumber: '45C', numberConfidence: 'current', operator: 'private', stopIds: ['state-bank', 'surathkal', 'kaikamba'], from: 'state-bank', to: 'kaikamba', headwayText: 'Irregular', oneWay: false });
    expect(route('37a')!.headwayMin).toBeUndefined();
  });

  test('turns a CSV sequence listed end to start round to Wikipedia’s direction', () => {
    expect(route('1a')).toMatchObject({ oldNumber: '7', headwayMin: 15, stopIds: ['state-bank', 'ladyhill', 'urwa-store'] });
  });

  test('reports an unconfirmed join and builds the Wikipedia route from start → via → end instead', () => {
    expect(report.unconfirmed).toEqual([{ wiki: '12 (old 19): State Bank → Bondel', csv: 'row 100 (19): State Bank → Pachanady' }]);
    expect(route('12')!.stopIds).toEqual(['state-bank', 'bondel']);
    expect(report.partial).toContainEqual({ route: '12 (Wikipedia, old 19)', missing: ['Carstreet', 'Urwa'] });
    expect(network.routes.some((r) => r.stopIds.includes('pachanady'))).toBe(false);
  });

  test('keeps the unlocated stop names of a route in their place, after the stop before them', () => {
    expect(route('12')!.missing).toEqual([{ after: 0, names: ['Carstreet', 'Urwa'] }]);
    expect(route('1')!.missing).toEqual([{ after: 0, names: ['Car Street', 'Mannagudda'] }]);
    expect(route('37a')!.missing).toEqual([{ after: 1, names: ['Katipalla'] }]);
    expect(route('kaikamba')!.missing).toBeUndefined();
  });

  test('places unlocated names against the corrected stops when a correction extends a route the build cut short', () => {
    const ksrtc = [...manual.ksrtc, { number: 'K1', stops: ['State Bank', 'Ladyhill', 'Kunjathbail', 'Inoli'], source: 'test' }];
    const correct = (stopIds: string[]) =>
      buildNetwork(raw, { ...manual, ksrtc, corrections: [{ type: 'replaceStops', routeId: 'k1', stopIds, source: 'test', date: '2026-12-08' }] }).network.routes.find((r) => r.id === 'k1')!.missing;
    expect(correct(['state-bank', 'ladyhill', 'kunjathbail'])).toEqual([{ after: 2, names: ['Inoli'] }]);
    expect(correct(['state-bank', 'ladyhill', 'urwa-store', 'kunjathbail'])).toEqual([{ after: 3, names: ['Inoli'] }]);
  });

  test('keeps a CSV route with no Wikipedia match under its old number', () => {
    expect(route('1')).toMatchObject({ number: '1', numberConfidence: 'old', headwayText: UNKNOWN_HEADWAY, stopIds: ['state-bank', 'ladyhill'] });
    expect(route('1')!.oldNumber).toBeUndefined();
  });

  test('drops a stop more than 5 km from its neighbours and reports it as a likely wrong match', () => {
    expect(report.wrongMatches).toEqual([{ route: '1 (CSV row 1)', stop: 'Kunjathbail', km: 13.3 }]);
    expect(network.stops.map((s) => s.id)).not.toContain('kunjathbail'); // no route uses it any more
  });

  test('drops routes with fewer than 2 matched stops and reports them', () => {
    expect(report.dropped).toEqual([
      { route: '43A (Wikipedia)', matched: 1, total: 5 },
      { route: '31B (CSV row 118)', matched: 1, total: 3 },
    ]);
    expect(network.routes.map((r) => r.id)).toEqual(['1a', '12', '37a', '1', 'kaikamba']);
  });

  test('adds KSRTC routes from ksrtc.json under their name as written, timings sorted with their source', () => {
    expect(route('kaikamba')).toMatchObject({ number: 'Kaikamba', operator: 'ksrtc', numberConfidence: 'current', headwayMin: 30, stopIds: ['surathkal', 'kaikamba'] });
    expect(report.counts).toMatchObject({ ksrtcRoutes: 1, ksrtcRoutesOut: 1 });
    expect(route('37a')!.departures).toEqual([{ fromStopId: 'state-bank', times: ['06:40', '10:40'], days: 'daily', source: 'test board', checked: '2026-12-01' }]);
  });

  test('names stops by their commonest source spelling, keeps OSM spellings as aliases and kn/hi from OSM only', () => {
    const urwa = network.stops.find((s) => s.id === 'urwa-store')!;
    expect(urwa).toEqual({ id: 'urwa-store', name: { en: 'Urwa Store' }, lat: 12.88, lon: 74.84, aliases: ['Urva Store'] });
    expect(network.stops.find((s) => s.id === 'ladyhill')!.name).toEqual({ en: 'Ladyhill', kn: 'ಲೇಡಿಹಿಲ್' });
  });

  test('matches a name to a place unless every spelling of it ends in a facility word', () => {
    const unmatched = (csv: string) => buildNetwork({ ...raw, csv }, manual).report.unmatched.map((u) => u.name).filter((n) => n.startsWith('Ladyhill'));
    expect(unmatched(raw.csv.replace('Urwa Store;Ladyhill', 'Urwa Store;Ladyhill Circle'))).toEqual([]);
    expect(unmatched(raw.csv.replaceAll('Ladyhill', 'Ladyhill Circle'))).toEqual(['Ladyhill Circle']);
  });

  test('lists unmatched names by the number of routes using them', () => {
    expect(report.unmatched.slice(0, 2)).toEqual([
      { name: 'Car Street', spellings: ['Car Street'], routes: 2, ambiguous: false },
      { name: 'Bajpe Adyapadi', spellings: ['Bajpe Adyapadi'], routes: 1, ambiguous: false },
    ]);
  });

  test('lists unmatched names that stops.json leaves without coordinates as needing a hand-collected location', () => {
    expect(report.handCollect).toEqual([]);
    const { report: r } = buildNetwork(raw, { ...manual, stops: [{ name: 'Car Street' }, { name: 'Surathkal' }] });
    expect(r.handCollect).toEqual([{ name: 'Car Street', routes: 2 }]);
    expect(r.unmatched.map((u) => u.name)).not.toContain('Car Street');
    expect(r.counts).toMatchObject({ stopNames: report.counts.stopNames, stopNamesMatched: report.counts.stopNamesMatched });
  });

  test('counts located names and route-stop references per matching tier', () => {
    expect(report.tiers.filter((t) => t.names)).toEqual([
      { tier: 'bus stop', names: 4, routes: 11 },
      { tier: 'place', names: 2, routes: 3 },
      { tier: 'fuzzy stop', names: 1, routes: 1 },
    ]);
    expect(report.counts).toMatchObject({ stopRefs: 26, stopRefsMatched: 15, stopNamesApprox: 2, routesFiveStops: 0 });
  });

  test('counts a route-stop reference as located only when its stop stays in an output route', () => {
    expect(report.counts.stopRefsLocated).toBe(12);
  });

  test('marks the stops left at an area approximate, and only those', () => {
    expect(network.stops.filter((s) => s.approx).map((s) => s.id)).toEqual(['bondel', 'ladyhill']);
    expect(report.approx).toEqual([
      { name: 'Ladyhill', routes: 2, from: 'place: node 2 "Ladyhill" (12.8700, 74.8400)' },
      { name: 'Bondel', routes: 1, from: 'place: node 5 "Bondel" (12.9000, 74.8500)' },
    ]);
    expect(report.counts).toMatchObject({ stopRefsOnStopByName: 9, stopRefsOnStopBefore: 9, stopRefsOnStop: 9 });
  });

  test('snaps an area stop to the unnamed bus stop on its route and reports the move', () => {
    const stopOnRoad = node(10, 12.8702, 74.8402, { highway: 'bus_stop' });
    const snapped = buildNetwork({ ...raw, overpass: { elements: [...raw.overpass.elements, stopOnRoad] } }, manual);
    expect(snapped.network.stops.find((s) => s.id === 'ladyhill')).toEqual({ id: 'ladyhill', name: { en: 'Ladyhill', kn: 'ಲೇಡಿಹಿಲ್' }, lat: 12.8702, lon: 74.8402, aliases: [] });
    expect(snapped.report.snaps).toEqual([
      { name: 'Ladyhill', routes: 2, from: 'place: node 2 "Ladyhill" (12.8700, 74.8400)', to: 'node 10 (12.8702, 74.8402)', metres: 31, reason: 'nearest on its routes, 22 m off the line' },
    ]);
    expect(snapped.report.counts).toMatchObject({ stopRefsOnStopBefore: 9, stopRefsOnStop: 11 });
  });

  test('keeps places within 800 m of a stop, with their nearby stops', () => {
    expect(network.places).toEqual([{ name: 'Town Hall', lat: 12.861, lon: 74.841, nearStopIds: ['state-bank'] }]);
  });

  test('indexes stops, places (by index) and route numbers for live search', () => {
    expect(search(network.searchIndex, 'urva')[0]).toMatchObject({ kind: 'stop', id: 'urwa-store' });
    expect(search(network.searchIndex, 'ಪುರಭವನ')[0]).toMatchObject({ kind: 'place', id: '0' });
    expect(search(network.searchIndex, '37A')[0]).toMatchObject({ kind: 'route', id: '37a' });
  });

  test('takes the version from the newest snapshot and the sources from the manifest', () => {
    expect(network.version).toBe('2026-12-08');
    expect(network.sources).toEqual(raw.manifest.sources);
  });

  test('is deterministic', () => {
    expect(JSON.stringify(buildNetwork(raw, manual))).toBe(JSON.stringify({ network, report }));
  });
});

describe('corrections.json', () => {
  const cited = { source: 'test #81', date: '2026-12-08' };
  const correct = (...corrections: Correction[]) => buildNetwork(raw, { ...manual, corrections }).network;
  const along = ['state-bank', 'urwa-store', 'surathkal', 'kaikamba'];

  test('addRoute adds a current route over located stops, searchable by its number', () => {
    const n = correct({ type: 'addRoute', number: '41A', stopIds: along, ...cited });
    expect(n.routes.find((r) => r.id === '41a')).toEqual({ id: '41a', number: '41A', numberConfidence: 'current', operator: 'private', from: 'state-bank', to: 'kaikamba', stopIds: along, headwayText: UNKNOWN_HEADWAY, oneWay: false });
    expect(search(n.searchIndex, '41A')[0]).toMatchObject({ kind: 'route', id: '41a' });
  });

  test('replaceStops wins over the Wikipedia and CSV stops', () => {
    const n = correct({ type: 'replaceStops', routeId: '37a', stopIds: along, ...cited });
    expect(n.routes.find((r) => r.id === '37a')).toMatchObject({ number: '37A', stopIds: along, from: 'state-bank', to: 'kaikamba' });
  });

  test('renumber gives a route the number on the bus and marks it current', () => {
    const n = correct({ type: 'renumber', routeId: '1', number: '1B', ...cited });
    expect(n.routes.find((r) => r.id === '1')).toMatchObject({ number: '1B', numberConfidence: 'current' });
    expect(search(n.searchIndex, '1B')[0]).toMatchObject({ kind: 'route', id: '1' });
  });

  test('discontinue removes the route, and the stops only it used', () => {
    const n = correct({ type: 'discontinue', routeId: '12', ...cited });
    expect(n.routes.map((r) => r.id)).not.toContain('12');
    expect(n.stops.map((s) => s.id)).not.toContain('bondel');
  });

  test('refuses a correction without a source or a date', () => {
    expect(() => correct({ type: 'discontinue', routeId: '12', source: ' ', date: '2026-12-08' })).toThrow('discontinue 12 needs a source and a date');
    expect(() => correct({ type: 'renumber', routeId: '1', number: '1B', source: 'test', date: '8 Dec' })).toThrow('renumber 1 needs a source and a date');
    expect(() => correct({ type: 'addRoute', number: '41A', stopIds: along } as unknown as Correction)).toThrow('addRoute 41A needs a source and a date');
  });

  test('refuses a correction to a route the build does not have', () => {
    expect(() => correct({ type: 'replaceStops', routeId: 'nope', stopIds: along, ...cited })).toThrow('replaceStops nope: no such route');
  });
});

describe('longestChain', () => {
  const at = (lat: number) => ({ lat, lon: 74.84 });

  test('keeps every stop when no hop is over 5 km', () => {
    expect(longestChain([at(12.86), at(12.89), at(12.92)])).toEqual([0, 1, 2]);
  });

  test('drops a lone stop far from both neighbours', () => {
    expect(longestChain([at(12.86), at(12.89), at(13.05), at(12.91)])).toEqual([0, 1, 3]);
  });

  test('drops a far first stop', () => {
    expect(longestChain([at(13.05), at(12.86), at(12.89)])).toEqual([1, 2]);
  });
});
