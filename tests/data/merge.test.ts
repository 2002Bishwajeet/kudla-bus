import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { TIMETABLE_SOURCE } from '../../scripts/data/ksrtc-timetable';
import { buildNetwork, longestChain, type Correction, type ManualBoarding, type ManualData, type RawData, type Timing } from '../../scripts/data/merge';
import { renderReport } from '../../scripts/data/report';
import { UNKNOWN_HEADWAY } from '../../scripts/data/route-draft';
import { validateNetwork } from '../../scripts/data/validate';
import type { MbusRoute, MbusSnapshot } from '../../scripts/fetch-mangalurubus';
import type { SlimElement } from '../../scripts/fetch-raw';
import { search } from '../../src/routing/search';
import type { Network } from '../../src/types';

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
  blog: [],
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
  corrections: [],
  timings: [{ routeId: '45c', fromStopId: 'state-bank', times: ['10:40', '06:40'], days: 'daily', source: 'test board', checked: '2026-12-01' }],
  fares: [{ operator: 'private', minimumInr: 13, studentNote: '', source: 'test', checked: '2026-06-13' }],
  boarding: [],
  idHistory: [],
};

const built = buildNetwork(raw, manual);
const { network, report } = built;
const route = (id: string) => network.routes.find((r) => r.id === id);

describe('buildNetwork', () => {
  test('takes MangaluruBus routes under their own numbers, with their stops in order', () => {
    expect(network.routes.map((r) => r.id)).toEqual(['14', '43a', '45c', '7', '19', '1', 'kaikamba']);
    expect(route('14')).toMatchObject({ number: '14', numberConfidence: 'current', operator: 'private', stopIds: ['state-bank', 'urwa-store', 'bondel'], oneWay: false });
    expect(route('45c')).toMatchObject({ number: '45C', numberConfidence: 'current', stopIds: ['state-bank', 'urwa-store', 'surathkal', 'kaikamba'] });
  });

  test('runs a government MangaluruBus route as KSRTC, and one not marked both ways as one-way', () => {
    expect(route('43a')).toMatchObject({ operator: 'ksrtc', oneWay: true, stopIds: ['surathkal', 'kaikamba'] });
  });

  test('merges a Wikipedia route into the MangaluruBus route with its old number and the same ends, keeping its frequency', () => {
    expect(route('45c')!.headwayText).toBe('Irregular');
    expect(network.routes.some((r) => r.number === '37A')).toBe(false);
  });

  test('keeps a Wikipedia route MangaluruBus lacks under its old number, with its CSV sequence turned to Wikipedia’s direction', () => {
    expect(route('7')).toMatchObject({ number: '7', numberConfidence: 'old', headwayMin: 15, stopIds: ['state-bank', 'ladyhill', 'urwa-store'] });
  });

  test('keeps a CSV route with no Wikipedia or MangaluruBus match under its number', () => {
    expect(route('1')).toMatchObject({ number: '1', numberConfidence: 'old', headwayText: UNKNOWN_HEADWAY, stopIds: ['state-bank', 'ladyhill'] });
  });

  test('compares the sources: only in MangaluruBus, kept, and left out for a taken number', () => {
    expect(report.comparison).toEqual({
      mbusOnly: ['14: State Bank → Bondel', '43A: Surathkal → Kaikamba'],
      kept: [
        '7 (Wikipedia 1A, old 7 + CSV row 36): State Bank → Urwa Store',
        '19 (Wikipedia 12, old 19): State Bank → Bondel',
        '1 (CSV row 1): State Bank → Kunjathbail',
        '31B (CSV row 118): State Bank → Dambel',
      ],
      differ: [],
      taken: [{ other: '43A (Wikipedia 43A): State Bank → Bajpe Adyapadi', mbus: '43A: Surathkal → Kaikamba' }],
    });
    expect(report.counts).toMatchObject({ mbusRoutes: 3, mbusFromSearch: 1, mbusPlaces: 5, mbusBusStops: 1, joined: 2, mergedIntoMbus: 1, numberTaken: 1, secondaryKept: 4 });
  });

  test('keeps a Wikipedia route on a MangaluruBus corridor under its own number, with its frequency, and pairs the two for the board check (#284)', () => {
    expect(route('19')).toMatchObject({ number: '19', numberConfidence: 'old', headwayText: 'Every hour', headwayMin: 60, stopIds: ['state-bank', 'bondel'] });
    expect(route('14')).toMatchObject({ headwayText: UNKNOWN_HEADWAY });
    expect(report.corridors).toEqual([{ route: '19 (19): State Bank → Bondel', ours: '14 (14): State Bank → Bondel' }]);
    expect(report.frequencies).toEqual({
      byNumber: [],
      unused: [{ row: '43A (Wikipedia 43A): State Bank → Bajpe Adyapadi', frequency: '9am 12pm 5pm', why: 'left out: its number is MangaluruBus 43A (Surathkal → Kaikamba)' }],
      shorterTrip: [],
    });
    expect(report.counts).toMatchObject({ routesWithFrequency: 3, routesWithFrequencyByNumber: 3 });
    const md = renderReport(report);
    expect(md).toContain('### Same corridor, different numbers: check the board');
    expect(md).toContain('| 19 (19): State Bank → Bondel | 14 (14): State Bank → Bondel |');
  });

  test('reports the frequency of a route it drops', () => {
    const noBondel = { elements: raw.overpass.elements.filter((e) => e.tags.name !== 'Bondel') };
    const { unused } = buildNetwork({ ...raw, overpass: noBondel }, manual).report.frequencies;
    expect(unused).toContainEqual({ row: '19 (Wikipedia 12, old 19)', frequency: 'Every hour', why: '19 (Wikipedia 12, old 19) dropped: fewer than 2 located stops' });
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
    expect(bridged.routes.find((r) => r.id === '7')!.stopIds).toEqual(['state-bank', 'town-hall', 'ladyhill', 'urwa-store']);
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
      buildNetwork(raw, { ...manual, ksrtc, corrections: [{ type: 'replaceStops', routeId: 'k1', stopIds, source: 'test', date: '2026-12-08' }] }).network.routes.find((r) => r.id === 'k1')!.missing;
    expect(correct(['state-bank', 'ladyhill', 'kunjathbail'])).toEqual([{ after: 2, names: ['Inoli'] }]);
    expect(correct(['state-bank', 'ladyhill', 'urwa-store', 'kunjathbail'])).toEqual([{ after: 3, names: ['Inoli'] }]);
  });

  test('drops a stop more than 5 km from its neighbours and reports it as a likely wrong match', () => {
    expect(report.wrongMatches).toEqual([{ route: '1 (CSV row 1)', stop: 'Kunjathbail', km: 13.3 }]);
    expect(network.stops.map((s) => s.id)).not.toContain('kunjathbail'); // no route uses it any more
  });

  test('drops routes with fewer than 2 matched stops and reports them, and the partial ones', () => {
    expect(report.dropped).toEqual([{ route: '31B (CSV row 118)', matched: 1, total: 3 }]);
    expect(report.partial).toContainEqual({ route: '1 (CSV row 1)', missing: ['Car Street', 'Mannagudda'] });
  });

  test('adds KSRTC routes from ksrtc.json under their name as written, timings sorted with their source', () => {
    expect(route('kaikamba')).toMatchObject({ number: 'Kaikamba', operator: 'ksrtc', numberConfidence: 'current', headwayMin: 30, stopIds: ['surathkal', 'kaikamba'] });
    expect(report.counts).toMatchObject({ ksrtcRoutes: 1, ksrtcRoutesOut: 2 });
    expect(route('45c')!.departures).toEqual([{ fromStopId: 'state-bank', times: ['06:40', '10:40'], days: 'daily', source: 'test board', checked: '2026-12-01' }]);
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
      { name: 'Carstreet', spellings: ['Carstreet'], routes: 1, ambiguous: false },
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
      { tier: 'bus stop', names: 3, routes: 10 },
      { tier: 'place', names: 2, routes: 4 },
      { tier: 'fuzzy stop', names: 1, routes: 3 },
    ]);
    expect(report.counts).toMatchObject({ stopRefs: 26, stopRefsMatched: 20, stopNamesApprox: 2, routesFiveStops: 0 });
  });

  test('counts a route-stop reference as located only when its stop stays in an output route', () => {
    expect(report.counts.stopRefsLocated).toBe(18);
  });

  test('marks the stops left at an area approximate, and only those', () => {
    expect(network.stops.filter((s) => s.approx).map((s) => s.id)).toEqual(['bondel', 'ladyhill']);
    expect(report.approx).toEqual([
      { name: 'Bondel', routes: 2, from: 'place: node 5 "Bondel" (12.9000, 74.8500)' },
      { name: 'Ladyhill', routes: 2, from: 'place: node 2 "Ladyhill" (12.8700, 74.8400)' },
    ]);
    expect(report.counts).toMatchObject({ stopRefsOnStopByName: 11, stopRefsOnStopBefore: 11, stopRefsOnStopMbus: 14, stopRefsOnStop: 14, stopsOnStop: 4, stopsOnMbus: 1 });
  });

  test('snaps an area stop to the unnamed bus stop on its route and reports the move', () => {
    const stopOnRoad = node(10, 12.8702, 74.8402, { highway: 'bus_stop' });
    const snapped = buildNetwork({ ...raw, overpass: { elements: [...raw.overpass.elements, stopOnRoad] } }, manual);
    expect(snapped.network.stops.find((s) => s.id === 'ladyhill')).toEqual({ id: 'ladyhill', name: { en: 'Ladyhill', kn: 'ಲೇಡಿಹಿಲ್' }, lat: 12.8702, lon: 74.8402, aliases: [] });
    expect(snapped.report.snaps).toEqual([
      { name: 'Ladyhill', routes: 2, from: 'place: node 2 "Ladyhill" (12.8700, 74.8400)', to: 'node 10 (12.8702, 74.8402)', metres: 31, reason: 'nearest on its routes, 22 m off the line' },
    ]);
    expect(snapped.report.counts).toMatchObject({ stopRefsOnStopMbus: 14, stopRefsOnStop: 16 });
  });

  test('keeps places within 800 m of a stop, with their nearby stops', () => {
    expect(network.places).toEqual([{ id: 'town-hall', name: 'Town Hall', lat: 12.861, lon: 74.841, nearStopIds: ['state-bank'] }]);
  });

  test('indexes stops, places and route numbers for live search', () => {
    expect(search(network.searchIndex, 'urva')[0]).toMatchObject({ kind: 'stop', id: 'urwa-store' });
    expect(search(network.searchIndex, 'ಪುರಭವನ')[0]).toMatchObject({ kind: 'place', id: 'town-hall' });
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
    expect(JSON.stringify(buildNetwork(raw, manual))).toBe(JSON.stringify(built));
  });
});

describe('the Mangalore India blog (#283)', () => {
  const blog = [
    { number: '99', stops: ['STATE BANK', 'LADYHILL', 'Bondel'] },
    { number: '98', stops: ['LADYHILL', 'Urwa Store'] },
    { number: '97', stops: ['LADYHILL', 'Nowhere Lane'] },
    { number: '96', stops: ['State Bank', 'Urwa Store', 'Bondel'] },
    { number: '14', stops: ['State Bank', 'Surathkal'] },
    { number: '45C', stops: ['State Bank', 'Urwa Store', 'Surathkal', 'Nowhere Lane', 'Kaikamba'] },
    { number: '43A', stops: ['Kaikamba', 'Urwa Store', 'Surathkal'] },
    { number: '31B', stops: ['State Bank', 'Dambel'] },
    { number: '19', stops: ['Urwa Store', 'Kaikamba'] },
    { number: '95', stops: ['State Bank', 'Ladyhill', 'Kunjathbail'] },
    { number: '43B', stops: ['Surathkal', 'Kaikamba'] },
    { number: '94', stops: ['State Bank', 'Town Hall'] },
  ];
  const withBlog = buildNetwork({ ...raw, blog }, manual);
  const blogRoute = (id: string) => withBlog.network.routes.find((r) => r.id === id);

  test('adds a route under a number no other source has, from its located stops, marked as from the blog with an old number', () => {
    expect(blogRoute('99')).toMatchObject({ number: '99', numberConfidence: 'old', source: 'blog', operator: 'private', headwayText: UNKNOWN_HEADWAY, stopIds: ['state-bank', 'ladyhill', 'bondel'] });
    expect(blogRoute('98')).toMatchObject({ source: 'blog', stopIds: ['ladyhill', 'urwa-store'] });
    expect(withBlog.report.blog.added).toEqual([
      '99 (99): State Bank → Bondel',
      '98 (98): Ladyhill → Urwa Store',
      '96 (96): State Bank → Bondel',
      '43B (43b): Surathkal → Kaikamba',
      '94 (94): State Bank → Town Hall',
    ]);
    expect(search(withBlog.network.searchIndex, '99')[0]).toMatchObject({ kind: 'route', id: '99' });
  });

  test('leaves every route of a higher source as it was, and marks none of them as from the blog', () => {
    for (const r of network.routes) expect(withBlog.network.routes.find((x) => x.id === r.id)).toEqual(r);
    expect(withBlog.network.routes.filter((r) => r.source).map((r) => r.id)).toEqual(['99', '98', '96', '43b', '94']);
  });

  test('keeps every search alias of a higher source, so a blog number that is another route’s Wikipedia number finds both', () => {
    const aliased = buildNetwork({ ...raw, blog: [...blog, { number: '1A', stops: ['Ladyhill', 'Bondel'] }, { number: '37A', stops: ['Urwa Store', 'Bondel'] }] }, manual).network;
    const routeTerms = (n: Network) => new Map(n.searchIndex.ids.flatMap((id, i) => (n.searchIndex.k[i] === 'r' ? [[id, n.searchIndex.t[i]] as const] : [])));
    const withAliases = routeTerms(aliased);
    for (const [id, terms] of routeTerms(network)) expect(withAliases.get(id)).toBe(terms);
    expect(search(aliased.searchIndex, '1A').map((r) => r.id)).toEqual(expect.arrayContaining(['7', '1a']));
    expect(search(aliased.searchIndex, '37A').map((r) => r.id)).toEqual(expect.arrayContaining(['45c', '37a']));
  });

  test('takes a number as an identity, letters included: 43B is added next to 43A, 96 next to the 14 that runs its corridor, and 19 joins the Wikipedia 19', () => {
    expect(blogRoute('43b')).toMatchObject({ number: '43B', source: 'blog', stopIds: ['surathkal', 'kaikamba'] });
    expect(blogRoute('96')).toMatchObject({ number: '96', source: 'blog', stopIds: ['state-bank', 'urwa-store', 'bondel'] });
    expect(blogRoute('19')).toEqual(route('19'));
  });

  test('pairs each added route with ours under another number on its corridor, next to the Wikipedia route MangaluruBus runs under another number', () => {
    expect(withBlog.report.corridors).toEqual([
      { route: '19 (19): State Bank → Bondel', ours: '14 (14): State Bank → Bondel' },
      { route: '43B (43b): Surathkal → Kaikamba', ours: '43A (43a): Surathkal → Kaikamba' },
      { route: '43B (43b): Surathkal → Kaikamba', ours: 'Kaikamba (kaikamba): Surathkal → Kaikamba' },
      { route: '96 (96): State Bank → Bondel', ours: '14 (14): State Bank → Bondel' },
    ]);
  });

  test('drops a blog route with fewer than 2 located stops, like any other', () => {
    expect(withBlog.report.dropped).toContainEqual({ route: '97 (Mangalore India blog)', matched: 1, total: 2 });
    expect(withBlog.network.routes.some((r) => r.number === '97')).toBe(false);
  });

  test('drops a blog route whose sparse stops the 5 km hop rule would cut to a fragment', () => {
    expect(withBlog.report.wrongMatches).toContainEqual(expect.objectContaining({ route: '95 (Mangalore India blog)', stop: 'Kunjathbail' }));
    expect(withBlog.report.dropped).toContainEqual({ route: '95 (Mangalore India blog)', matched: 2, total: 3 });
    expect(withBlog.network.routes.some((r) => r.number === '95')).toBe(false);
  });

  test('never names a stop by a spelling only the blog uses', () => {
    expect(withBlog.network.stops.find((s) => s.id === 'ladyhill')!.name.en).toBe('Ladyhill');
  });

  test('keeps a place whose OSM feature only a blog stop is at, under its id', () => {
    expect(blogRoute('94')!.stopIds).toEqual(['state-bank', 'town-hall']);
    expect(withBlog.network.places.map((p) => p.id)).toEqual(network.places.map((p) => p.id));
    expect(withBlog.network.places[0]).toMatchObject({ id: 'town-hall', name: 'Town Hall', lat: 12.861, lon: 74.841 });
  });

  test('reports where it disagrees with a route we show under its number: other ends, another stop order, or a number we do not show', () => {
    expect(withBlog.report.blog.disagree).toEqual([
      { route: '14', blog: 'State Bank → Surathkal', ours: '14 (14): State Bank → Bondel', differs: 'ends' },
      { route: '19', blog: 'Urwa Store → Kaikamba', ours: '19 (19): State Bank → Bondel', differs: 'ends' },
      { route: '31B', blog: 'State Bank → Dambel', ours: '—', differs: 'not in our data' },
      { route: '43A', blog: 'Kaikamba → Surathkal', ours: '43A (43a): Surathkal → Kaikamba', differs: 'stop order' },
    ]);
    expect(withBlog.report.counts).toMatchObject({ blogRows: 12, blogNew: 7, blogRoutesOut: 5 });
  });

  test('renders its counts, its routes, its corridor pairs and its disagreements in the report', () => {
    const md = renderReport(withBlog.report);
    expect(md).toContain('| Routes in: Mangalore India blog (a number listed twice counts twice) | 12 |');
    expect(md).toContain('### Routes added only by it\n\n| Route |\n| --- |\n| 99 (99): State Bank → Bondel |');
    expect(md).toContain('### Same corridor, different numbers: check the board');
    expect(md).toContain('| 96 (96): State Bank → Bondel | 14 (14): State Bank → Bondel |');
    expect(md).toContain('### Blog disagrees with our data');
    expect(md).toContain('| 43A | Kaikamba → Surathkal | 43A (43a): Surathkal → Kaikamba | stop order |');
  });
});

describe('stable ids and the id history', () => {
  const build = (extra: { routes?: MbusRoute[]; places?: MbusSnapshot['places']; elements?: SlimElement[] }, more: Partial<ManualData> = {}, previous = network) =>
    buildNetwork(
      {
        ...raw,
        overpass: { elements: [...raw.overpass.elements, ...(extra.elements ?? [])] },
        mangalurubus: { places: [...mbus.places, ...(extra.places ?? [])], routes: [...(extra.routes ?? []), ...mbus.routes] },
      },
      { ...manual, ...more },
      previous,
    );
  const keepsEveryId = (after: typeof network) => {
    expect(after.stops.map((s) => s.id)).toEqual(expect.arrayContaining(network.stops.map((s) => s.id)));
    for (const r of network.routes) expect(after.routes.find((x) => x.id === r.id), r.id).toMatchObject({ number: r.number, stopIds: r.stopIds });
    for (const p of network.places) expect(after.places.find((x) => x.id === p.id), p.id).toMatchObject({ name: p.name, lat: p.lat, lon: p.lon });
  };

  test('adding an unrelated stop and route leaves every existing id unchanged and the history as it was', () => {
    const places = [
      { id: 'p-aa', name: 'Aardvark', slug: 'aardvark' },
      { id: 'p-ab', name: 'Abbey', slug: 'abbey' },
    ];
    const elements = [node(20, 12.84, 74.84, { name: 'Aardvark', highway: 'bus_stop' }), node(21, 12.85, 74.84, { name: 'Abbey', highway: 'bus_stop' })];
    const after = build({ routes: [mbusRoute('0', ['p-aa', 'p-ab'], { id: 'r-0' })], places, elements });
    expect(after.network.stops.map((s) => s.id)).toEqual(expect.arrayContaining(['aardvark', 'abbey']));
    keepsEveryId(after.network);
    expect(after.idHistory).toEqual([]);
  });

  test('adding a landmark whose name sorts first leaves every existing place id unchanged', () => {
    const after = build({ elements: [node(22, 12.862, 74.842, { name: 'Aardvark College', amenity: 'college' })] });
    expect(after.network.places.map((p) => p.id)).toEqual(['aardvark-college', 'town-hall']);
    keepsEveryId(after.network);
  });

  test('keeps a place under its id when a route makes its OSM feature a stop, so a saved place still resolves (#284)', () => {
    const toTownHall = { routes: [mbusRoute('94', ['p-bank', 'p-th'])], places: [{ id: 'p-th', name: 'Town Hall', slug: 'town-hall' }] };
    const after = build(toTownHall).network;
    expect(after.routes.find((r) => r.number === '94')!.stopIds).toEqual(['state-bank', 'town-hall']);
    keepsEveryId(after);
    expect(build(toTownHall, {}, { ...network, places: [] }).network.places).toEqual([]);
  });

  test('gives namesake places farther apart than one stop -2, -3 from south to north', () => {
    const elements = [node(23, 12.9, 74.841, { name: 'Town Hall', amenity: 'townhall' }), node(24, 12.866, 74.841, { name: 'Town Hall', amenity: 'townhall' })];
    expect(build({ elements }).network.places.map((p) => `${p.id} ${p.lat}`)).toEqual(['town-hall 12.861', 'town-hall-2 12.866', 'town-hall-3 12.9']);
  });

  test('a stop renamed by a new commonest spelling takes the new id, and the history sends the old one there', () => {
    const routes = ['90', '91', '92'].map((n) => mbusRoute(n, ['p-sur', 'p-lh'], { id: `r-${n}` }));
    const after = build({ routes, places: [{ id: 'p-lh', name: 'Lady Hill', slug: 'lady-hill' }] });
    expect(after.network.stops.find((s) => s.id === 'lady-hill')!.name.en).toBe('Lady Hill');
    expect(after.idHistory).toEqual([{ kind: 'stop', from: 'ladyhill', to: 'lady-hill' }]);
    expect(after.network.moved.stop).toEqual({ ladyhill: 'lady-hill' });
  });

  test('names a stop by its MangaluruBus spelling even where Wikipedia and CSV routes spell it another way more often (#284)', () => {
    const after = build({ routes: [mbusRoute('90', ['p-sur', 'p-lh'])], places: [{ id: 'p-lh', name: 'Lady Hill', slug: 'lady-hill' }] });
    expect(after.network.stops.find((s) => s.id === 'lady-hill')).toMatchObject({ name: { en: 'Lady Hill', kn: 'ಲೇಡಿಹಿಲ್' }, aliases: ['Ladyhill'] });
  });

  test('a stop no route keeps never takes the id of one a route keeps', () => {
    const places = [{ id: 'p-bo', name: 'BOndél', slug: 'bo' }];
    const after = build({ routes: [mbusRoute('B1', ['p-bank', 'p-bo'])], places }, { stops: [{ name: 'BOndél', lat: 13.05, lon: 74.84, source: 'test' }] });
    expect(after.network.stops.filter((s) => s.id.startsWith('bondel')).map((s) => `${s.id} ${s.name.en}`)).toEqual(['bondel Bondel']);
    expect(after.idHistory).toEqual([]);
  });

  test('when a second route takes its number, every namesake carries its ends, and the bare id, its timings and corrections lead to the one with the same ends', () => {
    const corrections: Correction[] = [{ type: 'replaceStops', routeId: '45c', stopIds: ['state-bank', 'surathkal', 'kaikamba'], source: 'test', date: '2026-12-08' }];
    const after = build({ routes: [mbusRoute('45C', ['p-bondel', 'p-kai'], { id: 'r-45c-2' })] }, { corrections });
    expect(after.network.routes.filter((r) => r.number === '45C').map((r) => r.id).sort()).toEqual(['45c-bondel-kaikamba', '45c-state-bank-kaikamba']);
    expect(after.network.moved.route).toEqual({ '45c': '45c-state-bank-kaikamba' });
    expect(after.network.routes.find((r) => r.id === '45c-state-bank-kaikamba')).toMatchObject({
      stopIds: ['state-bank', 'surathkal', 'kaikamba'],
      departures: [expect.objectContaining({ fromStopId: 'state-bank', times: ['06:40', '10:40'] })],
    });
  });

  test('namesake routes on the same stops take their suffix by operator, not by source order', () => {
    const a = mbusRoute('60', ['p-bondel', 'p-kai'], { id: 'r-60a' });
    const b = mbusRoute('60', ['p-bondel', 'p-kai'], { id: 'r-60b', govt: true });
    const ids = (routes: MbusRoute[]) =>
      build({ routes })
        .network.routes.filter((r) => r.number === '60')
        .map((r) => `${r.id} ${r.operator}`)
        .sort();
    expect(ids([a, b])).toEqual(['60-bondel-kaikamba ksrtc', '60-bondel-kaikamba-2 private']);
    expect(ids([b, a])).toEqual(ids([a, b]));
  });

  test('a namesake route on the same ends whose stops sort first leaves the committed ones their ids and timings', () => {
    const elements = [node(26, 12.91, 74.845, { name: 'Abbey', highway: 'bus_stop' })];
    const places = [{ id: 'p-ab', name: 'Abbey', slug: 'abbey' }];
    const sixty = (via: string) => mbusRoute('60', ['p-bondel', via, 'p-kai'], { id: `r-60-${via}` });
    const timing = (routeId: string, time: string) => ({ ...manual.timings[0], routeId, fromStopId: 'bondel', times: [time] });
    const timings = [...manual.timings, timing('60-bondel-kaikamba', '08:00'), timing('60-bondel-kaikamba-2', '09:00')];
    const sixties = (n: Network) => n.routes.filter((r) => r.number === '60').map((r) => `${r.id} ${r.stopIds[1]} ${r.departures?.[0].times ?? ''}`);
    const committed = build({ routes: [sixty('p-sur'), sixty('p-urwa')], places, elements }, { timings }).network;
    expect(sixties(committed).sort()).toEqual(['60-bondel-kaikamba surathkal 08:00', '60-bondel-kaikamba-2 urwa-store 09:00']);
    const after = build({ routes: [sixty('p-ab'), sixty('p-sur'), sixty('p-urwa')], places, elements }, { timings }, committed);
    expect(sixties(after.network).sort()).toEqual(['60-bondel-kaikamba surathkal 08:00', '60-bondel-kaikamba-2 urwa-store 09:00', '60-bondel-kaikamba-3 abbey ']);
    expect(after.idHistory).toEqual([]);
  });

  test('a bare route id that becomes shared leads, with its timings, to the namesake on its stops, not the first one listed', () => {
    const elements = [node(26, 12.91, 74.845, { name: 'Abbey', highway: 'bus_stop' })];
    const places = [{ id: 'p-ab', name: 'Abbey', slug: 'abbey' }];
    const sixty = (via: string) => mbusRoute('60', ['p-bondel', via, 'p-kai'], { id: `r-60-${via}` });
    const timings = [...manual.timings, { ...manual.timings[0], routeId: '60', fromStopId: 'bondel', times: ['08:00'] }];
    const committed = build({ routes: [sixty('p-sur')], places, elements }, { timings }).network;
    expect(committed.routes.find((r) => r.id === '60')!.stopIds[1]).toBe('surathkal');
    const after = build({ routes: [sixty('p-ab'), sixty('p-sur')], places, elements }, { timings }, committed);
    const via = (id: string) => after.network.routes.find((r) => r.id === id)!;
    expect(after.network.moved.route).toEqual({ '60': '60-bondel-kaikamba-2' });
    expect(after.idHistory).toEqual([{ kind: 'route', from: '60', to: '60-bondel-kaikamba-2' }]);
    expect(via('60-bondel-kaikamba-2')).toMatchObject({ stopIds: ['bondel', 'surathkal', 'kaikamba'], departures: [expect.objectContaining({ times: ['08:00'] })] });
    expect(via('60-bondel-kaikamba').departures).toBeUndefined();
  });

  test('a stop only a correction uses keeps its id over an on-route namesake farther from it', () => {
    const addRoute = (stop: string): Correction => ({ type: 'addRoute', number: '99', stopIds: ['surathkal', stop], source: 'test', date: '2026-12-08' });
    const corrections = [addRoute('kodical')];
    const pin = { name: 'Kodicál', lat: 12.93, lon: 74.84, source: 'test' };
    const lone = mbusRoute('K1', ['p-kp'], { id: 'r-k1' });
    const pinned = { id: 'p-kp', name: 'Kodicál', slug: 'kp' };
    const committed = build({ routes: [lone], places: [pinned] }, { stops: [pin], corrections }).network;
    expect(committed.routes.find((r) => r.id === '99')!.stopIds).toEqual(['surathkal', 'kodical']);
    const elements = [node(27, 12.9345, 74.84, { name: 'Kodical', highway: 'bus_stop' })];
    const places = [pinned, { id: 'p-kod', name: 'Kodical', slug: 'kodical' }];
    const refresh = (more: Partial<ManualData>) =>
      build({ routes: [lone, mbusRoute('K2', ['p-sur', 'p-kod'], { id: 'r-k2' })], places, elements }, { stops: [pin], corrections, ...more }, committed);
    const after = refresh({});
    expect(after.network.stops.filter((s) => s.id.startsWith('kodical')).map((s) => `${s.id} ${s.name.en}`).sort()).toEqual(['kodical Kodicál', 'kodical-2 Kodical']);
    expect(after.network.routes.find((r) => r.id === '99')!.stopIds).toEqual(['surathkal', 'kodical']);
    expect(after.idHistory).toEqual([]);
    const idHistory = [{ kind: 'stop' as const, from: 'kodikal', to: 'kodical' }];
    const throughHistory = refresh({ idHistory, corrections: [addRoute('kodikal')] });
    expect(throughHistory.network.routes.find((r) => r.id === '99')!.stopIds).toEqual(['surathkal', 'kodical']);
    expect(throughHistory.network.stops.find((s) => s.id === 'kodical')!.name.en).toBe('Kodicál');
  });

  test('a namesake place added south of one leaves it its id', () => {
    const after = build({ elements: [node(25, 12.855, 74.841, { name: 'Town Hall', amenity: 'townhall' })] });
    expect(after.network.places.map((p) => `${p.id} ${p.lat}`)).toEqual(['town-hall-2 12.855', 'town-hall 12.861']);
    expect(after.idHistory).toEqual([]);
  });

  test('a stop no route keeps never takes the id of one a route keeps, even when it lies nearer the committed one', () => {
    const snapped = { ...network, stops: network.stops.map((s) => (s.id === 'bondel' ? { ...s, lat: 12.903 } : s)) };
    const pin = { name: 'BOndél', lat: 12.9029, lon: 74.85, source: 'test' };
    const after = build({ routes: [mbusRoute('B1', ['p-bo'])], places: [{ id: 'p-bo', name: 'BOndél', slug: 'bo' }] }, { stops: [pin] }, snapped);
    expect(after.network.stops.filter((s) => s.id.startsWith('bondel')).map((s) => `${s.id} ${s.name.en}`)).toEqual(['bondel Bondel']);
    expect(after.idHistory).toEqual([]);
  });

  test('a namesake stop that sorts first leaves the one already there its id', () => {
    const places = [{ id: 'p-bo', name: 'BOndél', slug: 'bo' }];
    const after = build({ routes: [mbusRoute('B1', ['p-bank', 'p-bo'])], places }, { stops: [{ name: 'BOndél', lat: 12.89, lon: 74.84, source: 'test' }] });
    expect(after.network.stops.filter((s) => s.id.startsWith('bondel')).map((s) => `${s.id} ${s.name.en}`).sort()).toEqual(['bondel Bondel', 'bondel-2 BOndél']);
    expect(after.idHistory).toEqual([]);
  });

  test('a route a correction added keeps its id, and later corrections and timings for it never reach a route like it', () => {
    const cited = { source: 'test', date: '2026-12-08' };
    const along = ['state-bank', 'urwa-store', 'surathkal', 'kaikamba'];
    const added: Correction = { type: 'addRoute', number: '99', stopIds: along, ...cited };
    const first = buildNetwork(raw, { ...manual, corrections: [added] }).network;
    const shortened: Correction = { type: 'replaceStops', routeId: '99', stopIds: ['state-bank', 'surathkal', 'kaikamba'], ...cited };
    const timings = [...manual.timings, { ...manual.timings[0], routeId: '99', times: ['07:00'] }];
    const after = buildNetwork(raw, { ...manual, corrections: [added, shortened], timings }, first);
    expect(after.idHistory).toEqual([]);
    expect(after.network.moved.route).toEqual({});
    expect(after.network.routes.find((r) => r.id === '99')).toMatchObject({ stopIds: shortened.stopIds, departures: [expect.objectContaining({ times: ['07:00'] })] });
    expect(after.network.routes.find((r) => r.id === '45c')).toMatchObject({ stopIds: along, departures: [expect.objectContaining({ times: ['06:40', '10:40'] })] });
  });

  test('routes corrections.json adds or renumbers take their ids by the same rule, and the old ids lead to them', () => {
    const cited = { source: 'test', date: '2026-12-08' };
    const ids = (n: Network, number: string) => n.routes.filter((r) => r.number === number).map((r) => r.id).sort();
    const added = build({}, { corrections: [{ type: 'addRoute', number: '45C', stopIds: ['surathkal', 'kaikamba'], ...cited }] }).network;
    expect(ids(added, '45C')).toEqual(['45c-state-bank-kaikamba', '45c-surathkal-kaikamba']);
    expect(added.moved.route).toEqual({ '45c': '45c-state-bank-kaikamba' });
    const renumbered = build({}, { corrections: [{ type: 'renumber', routeId: '7', number: '14', ...cited }] }).network;
    expect(ids(renumbered, '14')).toEqual(['14-state-bank-bondel', '14-state-bank-urwa-store']);
    expect(renumbered.moved.route).toEqual({ '14': '14-state-bank-bondel', '7': '14-state-bank-urwa-store' });
  });

  test('keeps every entry of the id history and resolves timings through it', () => {
    const idHistory = [
      { kind: 'stop' as const, from: 'old-bank', to: 'state-bank' },
      { kind: 'route' as const, from: '37a', to: '45c' },
    ];
    const timings = manual.timings.map((t) => ({ ...t, routeId: '37a', fromStopId: 'old-bank' }));
    const after = build({}, { idHistory, timings });
    expect(after.idHistory).toEqual(idHistory);
    expect(after.network.moved).toEqual({ stop: { 'old-bank': 'state-bank' }, place: {}, route: { '37a': '45c' } });
    expect(after.network.routes.find((r) => r.id === '45c')!.departures).toEqual(network.routes.find((r) => r.id === '45c')!.departures);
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

  test('replaceStops wins over the Wikipedia and CSV stops and confirms the route (#305)', () => {
    expect(correct().routes.find((r) => r.id === '7')).toMatchObject({ number: '7', numberConfidence: 'old' });
    const n = correct({ type: 'replaceStops', routeId: '7', stopIds: along, ...cited });
    expect(n.routes.find((r) => r.id === '7')).toMatchObject({ number: '7', numberConfidence: 'current', stopIds: along, from: 'state-bank', to: 'kaikamba' });
  });

  test('renumber gives a route the number on the bus, marks it current and names it after the number', () => {
    const n = correct({ type: 'renumber', routeId: '1', number: '1B', ...cited });
    expect(n.routes.find((r) => r.id === '1b')).toMatchObject({ number: '1B', numberConfidence: 'current' });
    expect(search(n.searchIndex, '1B')[0]).toMatchObject({ kind: 'route', id: '1b' });
  });

  test('discontinue removes the route, and the stops only it used', () => {
    const n = correct({ type: 'discontinue', routeId: '14', ...cited }, { type: 'discontinue', routeId: '19', ...cited });
    expect(n.routes.map((r) => r.id)).not.toContain('14');
    expect(n.stops.map((s) => s.id)).not.toContain('bondel');
  });

  test('refuses a correction without a source or a date', () => {
    expect(() => correct({ type: 'discontinue', routeId: '14', source: ' ', date: '2026-12-08' })).toThrow('discontinue 14 needs a source and a date');
    expect(() => correct({ type: 'renumber', routeId: '1', number: '1B', source: 'test', date: '8 Dec' })).toThrow('renumber 1 needs a source and a date');
    expect(() => correct({ type: 'addRoute', number: '41A', stopIds: along } as unknown as Correction)).toThrow('addRoute 41A needs a source and a date');
  });

  test('refuses a correction to a route the build does not have', () => {
    expect(() => correct({ type: 'replaceStops', routeId: 'nope', stopIds: along, ...cited })).toThrow('replaceStops nope: no such route');
  });
});

describe('boarding.json (#183)', () => {
  const point = { lat: 12.880012, lon: 74.840004, toward: 'surathkal', source: 'test #183' };
  const board = (boarding: ManualBoarding[], corrections: Correction[] = []) => buildNetwork(raw, { ...manual, boarding, corrections }, network).network;
  const urwa = (n: Network) => n.stops.find((s) => s.id === 'urwa-store')!;

  test('adds no points without entries', () => {
    expect(network.stops.some((s) => s.points)).toBe(false);
  });

  test('adds each point to its stop, rounded like the stop, with its source', () => {
    const n = board([{ stopId: 'urwa-store', ...point }]);
    expect(urwa(n).points).toEqual([{ lat: 12.88001, lon: 74.84, toward: 'surathkal', source: 'test #183' }]);
    expect(validateNetwork(n)).toEqual([]);
  });

  test('follows a renumbered route to its current id', () => {
    const renumber: Correction = { type: 'renumber', routeId: '1', number: '1B', source: 'test', date: '2026-12-08' };
    expect(urwa(board([{ stopId: 'urwa-store', routes: ['1'], ...point }], [renumber])).points![0].routes).toEqual(['1b']);
  });

  test('refuses a point for a stop the build does not have', () => {
    expect(() => board([{ stopId: 'nope', ...point }])).toThrow('boarding.json: no stop "nope"');
  });

  test('validation catches a point without a source, far from its stop, or toward a stop or for a route the network lacks', () => {
    const n = board([{ stopId: 'urwa-store', ...point, lat: 12.89, toward: 'nope', routes: ['gone'], source: ' ' }]);
    expect(validateNetwork(n)).toEqual([
      'stop urwa-store: a boarding point has no source',
      'stop urwa-store: a boarding point is more than 300 m away',
      'stop urwa-store: boarding point toward unknown stop nope',
      'stop urwa-store: boarding point for unknown route gone',
    ]);
  });
});

describe('KSRTC timetable (#142)', () => {
  const stand = { name: 'KSRTC Bus Stand', lat: 12.885, lon: 74.842, source: 'test pin', exact: true as const };
  const viaStand: ManualData = { ...manual, stops: [stand], ksrtc: [...manual.ksrtc, { number: 'Bondel', stops: ['KSRTC Bus Stand', 'Urwa Store', 'Bondel'], source: 'test news' }] };
  const hand = (checked: string): Timing => ({ routeId: 'bondel', fromStopId: 'ksrtc-bus-stand', times: ['06:00'], days: 'daily', source: 'board', checked });
  const withTimetable = (timings: Timing[]) => buildNetwork({ ...raw, ksrtcTimetable: fixture('ksrtc-timetable.txt') }, { ...viaStand, timings: [...manual.timings, ...timings] });
  const departures = (n: Network) => n.routes.find((r) => r.id === 'bondel')!.departures;

  test('without the timetable, adds no departures and no report section', () => {
    const { network: n, report: r } = buildNetwork(raw, viaStand);
    expect(departures(n)).toBeUndefined();
    expect(r.timetable).toBeUndefined();
    expect(renderReport(r)).not.toContain('KSRTC timetable');
  });

  test('times a KSRTC route from the stand, past via places outside the network, and reports the match rate and the rows it could not place', () => {
    const { network: n, report: r } = withTimetable([]);
    expect(departures(n)).toEqual([{ fromStopId: 'ksrtc-bus-stand', times: ['05:20', '09:47', '10:30', '17:00'], days: 'daily', source: TIMETABLE_SOURCE, checked: '2025-06-25' }]);
    expect(n.routes.find((x) => x.id === '45c')!.departures).toHaveLength(1);
    expect(r.timetable).toMatchObject({ rows: 8, matched: 5, conflicts: [] });
    expect(r.timetable!.unmatched.map((u) => u.to)).toEqual(['Dharmasthala', 'Kaikamba', 'Kundapura']);
    expect(renderReport(r)).toContain('5 of 8 departures (63%)');
  });

  test('the newer of timings.json and the timetable wins for the same route and stop, and the conflict is reported', () => {
    const newer = withTimetable([hand('2025-10-04')]);
    expect(departures(newer.network)).toEqual([expect.objectContaining({ source: 'board', times: ['06:00'] })]);
    expect(newer.report.timetable!.conflicts).toEqual([
      { route: 'bondel', stop: 'ksrtc-bus-stand', kept: 'board (2025-10-04): 06:00', dropped: `${TIMETABLE_SOURCE} (2025-06-25): 05:20, 09:47, 10:30, 17:00` },
    ]);
    const older = withTimetable([hand('2024-01-01')]);
    expect(departures(older.network)).toEqual([expect.objectContaining({ source: TIMETABLE_SOURCE })]);
    expect(renderReport(older.report)).toContain('board (2024-01-01): 06:00');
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
