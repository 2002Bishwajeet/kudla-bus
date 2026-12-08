import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { UNKNOWN_HEADWAY } from '../../scripts/data/drafts';
import { buildNetwork, longestChain, type ManualData, type RawData } from '../../scripts/data/merge';
import type { MbusRoute, MbusSnapshot } from '../../scripts/fetch-mangalurubus';
import type { SlimElement } from '../../scripts/fetch-raw';
import { search } from '../../src/routing/search';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/data/${name}`, import.meta.url), 'utf8');
const node = (id: number, lat: number, lon: number, tags: Record<string, string>): SlimElement => ({ type: 'node', id, lat, lon, tags });
const mbusRoute = (name: string, placeIds: string[], extra: Partial<MbusRoute> = {}): MbusRoute => ({
  id: `r-${name}`,
  name,
  foundBy: '/all-routes',
  local: true,
  govt: false,
  express: false,
  direction: 'both',
  placeIds,
  ...extra,
});

const mbus: MbusSnapshot = {
  places: [
    { id: 'p-bank', name: 'State Bank', slug: 'state-bank' },
    { id: 'p-urwa', name: 'Urwa Store', slug: 'urwa-store' },
    { id: 'p-bondel', name: 'Bondel', slug: 'bondel' },
    { id: 'p-sur', name: 'Surathkal', slug: 'surathkal', busStop: { lat: 12.9005, lon: 74.8405, description: 'Surathkal Market', twoWay: true } },
    { id: 'p-kai', name: 'Kaikamba', slug: 'kaikamba' },
  ],
  routes: [
    mbusRoute('14', ['p-bank', 'p-urwa', 'p-bondel']),
    mbusRoute('43A', ['p-sur', 'p-kai'], { govt: true, direction: 'up', foundBy: '/routes-search/4' }),
    mbusRoute('45C', ['p-bank', 'p-urwa', 'p-sur', 'p-kai']),
  ],
};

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
  mangalurubus: mbus,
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
  gaps: [],
  corrections: [{ routeId: '7', set: { oneWay: true } }],
  timings: [{ routeId: '45c', fromStopId: 'state-bank', times: ['10:40', '06:40'], days: 'daily', source: 'test board', checked: '2026-12-01' }],
  fares: [{ operator: 'private', minimumInr: 13, studentNote: '', source: 'test', checked: '2026-06-13' }],
};

const { network, report } = buildNetwork(raw, manual);
const route = (id: string) => network.routes.find((r) => r.id === id);

describe('buildNetwork', () => {
  test('takes MangaluruBus routes under their own numbers, with their stops in order', () => {
    expect(network.routes.map((r) => r.id)).toEqual(['14', '43a', '45c', '7', '1', 'kaikamba']);
    expect(route('14')).toMatchObject({ number: '14', numberConfidence: 'current', operator: 'private', stopIds: ['state-bank', 'urva-store', 'bondel'], headwayText: UNKNOWN_HEADWAY, oneWay: false });
    expect(route('45c')).toMatchObject({ number: '45C', numberConfidence: 'current', stopIds: ['state-bank', 'urva-store', 'surathkal', 'kaikamba'] });
  });

  test('runs a government MangaluruBus route as KSRTC, and one not marked both ways as one-way', () => {
    expect(route('43a')).toMatchObject({ operator: 'ksrtc', oneWay: true, stopIds: ['surathkal', 'kaikamba'] });
  });

  test('merges a Wikipedia route into the MangaluruBus route with its old number and the same ends, keeping its frequency', () => {
    expect(route('45c')!.headwayText).toBe('Irregular');
    expect(network.routes.some((r) => r.number === '37A')).toBe(false);
  });

  test('keeps a Wikipedia route MangaluruBus lacks under its old number, with its CSV sequence turned to Wikipedia’s direction', () => {
    expect(route('7')).toMatchObject({ number: '7', numberConfidence: 'old', headwayMin: 15, stopIds: ['state-bank', 'ladyhill', 'urva-store'] });
  });

  test('keeps a CSV route with no Wikipedia or MangaluruBus match under its number', () => {
    expect(route('1')).toMatchObject({ number: '1', numberConfidence: 'old', headwayText: UNKNOWN_HEADWAY, stopIds: ['state-bank', 'ladyhill'] });
  });

  test('compares the sources: only in MangaluruBus, kept, merged under another number, and left out for a taken number', () => {
    expect(report.comparison).toEqual({
      mbusOnly: ['43A: Surathkal → Kaikamba'],
      kept: [
        '7 (Wikipedia 1A, old 7 + CSV row 36): State Bank → Urwa Store',
        '1 (CSV row 1): State Bank → Kunjathbail',
        '31B (CSV row 118): State Bank → Dambel',
      ],
      differ: [{ mbus: '14: State Bank → Bondel', other: '19 (Wikipedia 12, old 19): State Bank → Bondel', differs: 'number' }],
      taken: [{ other: '43A (Wikipedia 43A): State Bank → Bajpe Adyapadi', mbus: '43A: Surathkal → Kaikamba' }],
    });
    expect(report.counts).toMatchObject({ mbusRoutes: 3, mbusFromSearch: 1, mbusPlaces: 5, mbusBusStops: 1, joined: 2, mergedIntoMbus: 2, numberTaken: 1, secondaryKept: 3 });
  });

  test('reports an unconfirmed join', () => {
    expect(report.unconfirmed).toEqual([{ wiki: '12 (old 19): State Bank → Bondel', csv: 'row 100 (19): State Bank → Pachanady' }]);
    expect(network.routes.some((r) => r.stopIds.includes('pachanady'))).toBe(false);
  });

  test('puts a stop at its MangaluruBus bus stop, exactly, with the bus stop’s description as an alias', () => {
    expect(network.stops.find((s) => s.id === 'surathkal')).toEqual({ id: 'surathkal', name: { en: 'Surathkal' }, lat: 12.9005, lon: 74.8405, aliases: ['Surathkal Market'] });
  });

  test('fills a gap from gaps.json in whichever direction the route runs', () => {
    const gaps = [{ between: ['Ladyhill', 'State Bank'] as [string, string], via: ['Town Hall'], source: 'test' }];
    const bridged = buildNetwork(raw, { ...manual, gaps }).network;
    expect(bridged.routes.find((r) => r.id === '7')!.stopIds).toEqual(['state-bank', 'town-hall', 'ladyhill', 'urva-store']);
  });

  test('keeps the unlocated stop names of a route in their place, after the stop before them', () => {
    expect(route('1')!.missing).toEqual([{ after: 0, names: ['Car Street', 'Mannagudda'] }]);
    expect(route('45c')!.missing).toBeUndefined();
    expect(route('kaikamba')!.missing).toBeUndefined();
    const places = [...mbus.places, { id: 'p-kat', name: 'Katipalla', slug: 'katipalla' }];
    const routes = [...mbus.routes, mbusRoute('2', ['p-bank', 'p-urwa', 'p-kat', 'p-sur'])];
    const withGap = buildNetwork({ ...raw, mangalurubus: { places, routes } }, manual).network;
    expect(withGap.routes.find((r) => r.id === '2')!.missing).toEqual([{ after: 1, names: ['Katipalla'] }]);
  });

  test('places unlocated names against the corrected stops when a correction extends a route the build cut short', () => {
    const ksrtc = [...manual.ksrtc, { number: 'K1', stops: ['State Bank', 'Ladyhill', 'Kunjathbail', 'Inoli'], source: 'test' }];
    const correct = (stopIds: string[]) =>
      buildNetwork(raw, { ...manual, ksrtc, corrections: [{ routeId: 'k1', set: { stopIds } }] }).network.routes.find((r) => r.id === 'k1')!.missing;
    expect(correct(['state-bank', 'ladyhill', 'kunjathbail'])).toEqual([{ after: 2, names: ['Inoli'] }]);
    expect(correct(['state-bank', 'ladyhill', 'urva-store', 'kunjathbail'])).toEqual([{ after: 3, names: ['Inoli'] }]);
  });

  test('drops a stop more than 5 km from its neighbours and reports it as a likely wrong match', () => {
    expect(report.wrongMatches).toEqual([{ route: '1 (CSV row 1)', stop: 'Kunjathbail', km: 13.3 }]);
    expect(network.stops.map((s) => s.id)).not.toContain('kunjathbail'); // no route uses it any more
  });

  test('drops routes with fewer than 2 matched stops and reports them, and the partial ones', () => {
    expect(report.dropped).toEqual([{ route: '31B (CSV row 118)', matched: 1, total: 3 }]);
    expect(report.partial).toContainEqual({ route: '1 (CSV row 1)', missing: ['Car Street', 'Mannagudda'] });
  });

  test('adds KSRTC routes from ksrtc.json under their name as written, timings sorted with their source, and corrections last', () => {
    expect(route('kaikamba')).toMatchObject({ number: 'Kaikamba', operator: 'ksrtc', numberConfidence: 'current', headwayMin: 30, stopIds: ['surathkal', 'kaikamba'] });
    expect(report.counts).toMatchObject({ ksrtcRoutes: 1, ksrtcRoutesOut: 2 });
    expect(route('45c')!.departures).toEqual([{ fromStopId: 'state-bank', times: ['06:40', '10:40'], days: 'daily', source: 'test board', checked: '2026-12-01' }]);
    expect(route('7')!.oneWay).toBe(true);
  });

  test('names stops by their commonest source spelling and ids them by the OSM name, keeps OSM spellings as aliases and kn/hi from OSM only', () => {
    const urwa = network.stops.find((s) => s.id === 'urva-store')!;
    expect(urwa).toEqual({ id: 'urva-store', name: { en: 'Urwa Store' }, lat: 12.88, lon: 74.84, aliases: ['Urva Store'] });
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
      { name: 'Dambel', spellings: ['Dambel'], routes: 1, ambiguous: false },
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
      { tier: 'MangaluruBus', names: 1, routes: 3 },
      { tier: 'bus stop', names: 3, routes: 9 },
      { tier: 'place', names: 2, routes: 3 },
      { tier: 'fuzzy stop', names: 1, routes: 3 },
    ]);
    expect(report.counts).toMatchObject({ stopRefs: 22, stopRefsMatched: 18, stopNamesApprox: 2, routesFiveStops: 0 });
  });

  test('counts a route-stop reference as located only when its stop stays in an output route', () => {
    expect(report.counts.stopRefsLocated).toBe(16);
  });

  test('marks the stops left at an area approximate, and only those', () => {
    expect(network.stops.filter((s) => s.approx).map((s) => s.id)).toEqual(['bondel', 'ladyhill']);
    expect(report.approx).toEqual([
      { name: 'Ladyhill', routes: 2, from: 'place: node 2 "Ladyhill" (12.8700, 74.8400)' },
      { name: 'Bondel', routes: 1, from: 'place: node 5 "Bondel" (12.9000, 74.8500)' },
    ]);
    expect(report.counts).toMatchObject({ stopRefsOnStopByName: 10, stopRefsOnStopBefore: 10, stopRefsOnStopMbus: 13, stopRefsOnStop: 13, stopsOnStop: 4, stopsOnMbus: 1 });
  });

  test('snaps an area stop to the unnamed bus stop on its route and reports the move', () => {
    const stopOnRoad = node(10, 12.8702, 74.8402, { highway: 'bus_stop' });
    const snapped = buildNetwork({ ...raw, overpass: { elements: [...raw.overpass.elements, stopOnRoad] } }, manual);
    expect(snapped.network.stops.find((s) => s.id === 'ladyhill')).toEqual({ id: 'ladyhill', name: { en: 'Ladyhill', kn: 'ಲೇಡಿಹಿಲ್' }, lat: 12.8702, lon: 74.8402, aliases: [] });
    expect(snapped.report.snaps).toEqual([
      { name: 'Ladyhill', routes: 2, from: 'place: node 2 "Ladyhill" (12.8700, 74.8400)', to: 'node 10 (12.8702, 74.8402)', metres: 31, reason: 'nearest on its routes, 22 m off the line' },
    ]);
    expect(snapped.report.counts).toMatchObject({ stopRefsOnStopMbus: 13, stopRefsOnStop: 15 });
  });

  test('keeps places within 800 m of a stop, with their nearby stops', () => {
    expect(network.places).toEqual([{ name: 'Town Hall', lat: 12.861, lon: 74.841, nearStopIds: ['state-bank'] }]);
  });

  test('indexes stops, places (by index) and route numbers for live search', () => {
    expect(search(network.searchIndex, 'urva')[0]).toMatchObject({ kind: 'stop', id: 'urva-store' });
    expect(search(network.searchIndex, 'ಪುರಭವನ')[0]).toMatchObject({ kind: 'place', id: '0' });
    expect(search(network.searchIndex, '45C')[0]).toMatchObject({ kind: 'route', id: '45c' });
  });

  test('finds a route by its Wikipedia new number unless another route has that number', () => {
    expect(search(network.searchIndex, '37A')[0]).toMatchObject({ kind: 'route', id: '45c' });
    expect(search(network.searchIndex, '1A')[0]).toMatchObject({ kind: 'route', id: '7' });
    const taken = buildNetwork({ ...raw, mangalurubus: { ...mbus, routes: [...mbus.routes, mbusRoute('1A', ['p-sur', 'p-kai'])] } }, manual).network;
    expect(search(taken.searchIndex, '1A').map((r) => r.id)).toEqual(['1a']);
  });

  test('takes the version from the newest snapshot and the sources from the manifest', () => {
    expect(network.version).toBe('2026-12-08');
    expect(network.sources).toEqual(raw.manifest.sources);
  });

  test('is deterministic', () => {
    expect(JSON.stringify(buildNetwork(raw, manual))).toBe(JSON.stringify({ network, report }));
  });
});

describe('stable ids', () => {
  const withMbus = (routes: MbusRoute[], places: MbusSnapshot['places'] = [], elements: SlimElement[] = []) =>
    buildNetwork(
      { ...raw, overpass: { elements: [...raw.overpass.elements, ...elements] }, mangalurubus: { places: [...mbus.places, ...places], routes: [...routes, ...mbus.routes] } },
      manual,
    ).network;
  const keepsEveryId = (after: typeof network) => {
    expect(after.stops.map((s) => s.id)).toEqual(expect.arrayContaining(network.stops.map((s) => s.id)));
    for (const r of network.routes) expect(after.routes.find((x) => x.id === r.id), r.id).toMatchObject({ number: r.number, stopIds: r.stopIds });
  };

  test('adding an unrelated stop and route leaves every existing id unchanged', () => {
    const places = [
      { id: 'p-aa', name: 'Aardvark', slug: 'aardvark' },
      { id: 'p-ab', name: 'Abbey', slug: 'abbey' },
    ];
    const elements = [node(20, 12.84, 74.84, { name: 'Aardvark', highway: 'bus_stop' }), node(21, 12.85, 74.84, { name: 'Abbey', highway: 'bus_stop' })];
    const after = withMbus([mbusRoute('0', ['p-aa', 'p-ab'], { id: 'r-0' })], places, elements);
    expect(after.stops.map((s) => s.id)).toEqual(expect.arrayContaining(['aardvark', 'abbey']));
    keepsEveryId(after);
  });

  test('a stop keeps its id when another spelling of it becomes the commonest', () => {
    const places = [{ id: 'p-lh', name: 'Lady Hill', slug: 'lady-hill' }];
    const routes = ['90', '91', '92'].map((n) => mbusRoute(n, ['p-sur', 'p-lh'], { id: `r-${n}` }));
    const after = withMbus(routes, places);
    expect(after.stops.find((s) => s.id === 'ladyhill')!.name.en).toBe('Lady Hill');
    keepsEveryId(after);
  });

  test('a stop matched by a misspelling takes its id from the OSM name, so an earlier-sorting spelling does not rename it', () => {
    const places = [
      { id: 'p-hk', name: 'Hampankata', slug: 'hampankata' },
      { id: 'p-hk2', name: 'Hampan Katta', slug: 'hampan-katta' },
    ];
    const elements = [node(22, 12.93, 74.84, { name: 'Hampankatta', highway: 'bus_stop' })];
    const stopIds = (routes: MbusRoute[]) => withMbus(routes, places, elements).routes.flatMap((r) => (r.number.startsWith('H') ? r.stopIds : []));
    const one = mbusRoute('H1', ['p-kai', 'p-hk'], { id: 'r-h1' });
    expect(stopIds([one])).toEqual(['kaikamba', 'hampankatta']);
    expect(stopIds([one, mbusRoute('H2', ['p-kai', 'p-hk2'], { id: 'r-h2' })])).toEqual(['kaikamba', 'hampankatta', 'kaikamba', 'hampankatta']);
  });

  test('a stop id keeps the facility word of its OSM name and drops a trailing "Bus stop"', () => {
    const places = [{ id: 'p-pw', name: 'Pumpwell', slug: 'pumpwell' }];
    const elements = [node(23, 12.93, 74.84, { name: 'Pumpwell Circle', highway: 'bus_stop' })];
    const after = withMbus([mbusRoute('P1', ['p-kai', 'p-pw'], { id: 'r-p1' })], places, elements);
    expect(after.routes.find((r) => r.number === 'P1')!.stopIds).toEqual(['kaikamba', 'pumpwell-circle']);
  });

  test('a stop keeps its id when the sources switch from its alt_name to its name', () => {
    const elements = [node(24, 12.93, 74.84, { name: 'Mangaluru Junction', alt_name: 'Mangalore Junction', highway: 'bus_stop' })];
    const stopIds = (spelling: string) =>
      withMbus([mbusRoute('J1', ['p-kai', 'p-j'], { id: 'r-j1' })], [{ id: 'p-j', name: spelling, slug: 'j' }], elements).routes.find((r) => r.number === 'J1')!.stopIds;
    expect(stopIds('Mangalore Junction')).toEqual(['kaikamba', 'mangaluru-junction']);
    expect(stopIds('Mangaluru Junction')).toEqual(stopIds('Mangalore Junction'));
  });

  test('namesake routes on the same stops take their suffix by operator, not by source order', () => {
    const a = mbusRoute('60', ['p-bondel', 'p-kai'], { id: 'r-60a' });
    const b = mbusRoute('60', ['p-bondel', 'p-kai'], { id: 'r-60b', govt: true });
    const ids = (routes: MbusRoute[]) =>
      withMbus(routes)
        .routes.filter((r) => r.number === '60')
        .map((r) => `${r.id} ${r.operator}`)
        .sort();
    expect(ids([a, b])).toHaveLength(2);
    expect(ids([b, a])).toEqual(ids([a, b]));
  });

  test('routes that share a number carry their ends in the id, whatever order the sources list them in', () => {
    const a = mbusRoute('50', ['p-bank', 'p-sur'], { id: 'r-50a' });
    const b = mbusRoute('50', ['p-urwa', 'p-kai'], { id: 'r-50b' });
    const c = mbusRoute('50', ['p-bank', 'p-urwa', 'p-sur'], { id: 'r-50c' });
    const ids = (routes: MbusRoute[]) =>
      withMbus(routes)
        .routes.filter((r) => r.number === '50')
        .map((r) => `${r.id} ${r.stopIds.length}`)
        .sort();
    expect(ids([a, b, c])).toEqual(['50-state-bank-surathkal 2', '50-state-bank-surathkal-2 3', '50-urva-store-kaikamba 2']);
    expect(ids([c, b, a])).toEqual(ids([a, b, c]));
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
