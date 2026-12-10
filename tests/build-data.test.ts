import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { build, buildData, NETWORK_FILE, PLACES_FILE, ROOT } from '../scripts/build-data';
import { TIMETABLE_SOURCE, TIMETABLE_URL, type ManualSources } from '../scripts/data/ksrtc-timetable';
import { KSRTC_FILE } from '../scripts/fetch-ksrtc';
import { SAME_STOP_M, type ManualStop } from '../scripts/data/match';
import { ISO_DATE, type Correction, type Gap, type ManualData, type ManualRoute, type Timing } from '../scripts/data/merge';
import { MBUS_FILE, MBUS_SOURCE, type MbusSnapshot } from '../scripts/fetch-mangalurubus';
import { BLOG_FILE } from '../scripts/fetch-mangaloreindia';
import { busStopFilter, sha256, type SlimElement } from '../scripts/fetch-raw';
import { currentId, indexNetwork } from '../src/data';
import { haversine, type LatLon } from '../src/routing/geo';
import { plan } from '../src/routing/plan';
import { timing } from '../src/departures';
import { normalise } from '../src/routing/normalise';
import { searchPlaces } from '../src/routing/search';
import { setLang } from '../src/i18n/t';

const read = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const manualStops = read('data/manual/stops.json') as ManualData['stops'];
const survey = /^survey:#\d+$/;
/** Placed by the owner where OSM has no bus stop; see NOTICE.md "Owner corrections". */
const owner = /^owner correction \d{4}-\d{2}-\d{2}\b/;
const placedByHand = (source: string) => survey.test(source) || owner.test(source);
const pinned = (s: ManualData['stops'][number]): s is ManualStop => 'lat' in s;
const mbus = read(`data/raw/${MBUS_FILE}`) as MbusSnapshot;
/** Routes with 5 or more located stops on main before #50. */
const ROUTES_FIVE_STOPS_BEFORE = 75;
const manifest = read('data/raw/manifest.json') as { sources: { url: string; sha256: string; file?: string }[] };
const manifestEntry = (source: string) => manifest.sources.find((s) => s.url === /https:\/\/\S+/.exec(source)?.[0]);
const snapshot = (source: string) => readFileSync(path.join(ROOT, 'data/raw', manifestEntry(source)!.file!), 'utf8');
/** Each test runs the whole build once or more, about 3 s apiece, and a loaded machine slows that past vitest's 5 s default (#283). */
const BUILD_TIMEOUT_MS = 60_000;

describe('npm run data:build', { timeout: BUILD_TIMEOUT_MS }, () => {
  test('locates at least 78% of route-stop references: matched and kept by the 5 km check', () => {
    const { counts } = build().report;
    expect(counts.stopRefsLocated / counts.stopRefs).toBeGreaterThanOrEqual(0.78);
  });

  test('keeps at least as many routes with 5 or more located stops as before #50', () => {
    expect(build().report.counts.routesFiveStops).toBeGreaterThanOrEqual(ROUTES_FIVE_STOPS_BEFORE);
  });

  test('lists every stops.json entry without coordinates under "Needs a hand-collected location"', () => {
    const { handCollect } = build().report;
    const unlocated = manualStops.filter((s) => !pinned(s)).map((s) => s.name);
    expect(unlocated.length).toBeGreaterThan(0);
    expect(handCollect.map((h) => h.name).sort()).toEqual(unlocated.sort());
  });

  test('keeps every name that needs a hand-collected location on the routes the build keeps, in place between located stops', () => {
    const { network, report } = build();
    const shown = new Set(network.routes.flatMap((r) => (r.missing ?? []).flatMap((m) => m.names)));
    const onKeptRoutes = new Set(report.partial.flatMap((p) => p.missing));
    const kept = report.handCollect.filter((h) => onKeptRoutes.has(h.name));
    expect(kept.length).toBeGreaterThan(0);
    for (const { name } of kept) expect(shown, name).toContain(name);
    for (const r of network.routes) for (const m of r.missing ?? []) expect(m.after, r.id).toBeLessThan(r.stopIds.length);
  });

  test('puts no two stops within 50 m of each other', () => {
    const { stops } = build().network;
    const close = stops.flatMap((a, i) => stops.slice(i + 1).filter((b) => haversine(a, b) < 50).map((b) => `${a.id} ~ ${b.id}`));
    expect(close).toEqual([]);
  });

  test('puts at least 45% of located route-stop references on a real OSM stop, platform or bus station', () => {
    const { counts } = build().report;
    expect(counts.stopRefsOnStop / counts.stopRefsLocated).toBeGreaterThanOrEqual(0.45);
  });

  test('puts every stop not marked approx on an OSM bus stop, platform or bus station or a MangaluruBus bus stop, moving none more than 600 m', () => {
    const { elements } = read('data/raw/overpass.json') as { elements: SlimElement[] };
    const isBusOrPlatform = busStopFilter(elements);
    const real: LatLon[] = [
      ...(elements.filter((e) => e.lat !== undefined && (e.tags.amenity === 'bus_station' || isBusOrPlatform(e))) as (SlimElement & LatLon)[]),
      ...mbus.places.flatMap((p) => (p.busStop ? [p.busStop] : [])),
    ];
    const { network, report } = build();
    // A stop matched by name sits at the centroid of same-name features up to 150 m apart.
    const ownerPinned = new Set(manualStops.filter(pinned).filter((m) => owner.test(m.source)).map((m) => m.name));
    for (const s of network.stops.filter((x) => !x.approx && !ownerPinned.has(x.name.en))) expect(Math.min(...real.map((e) => haversine(s, e))), s.id).toBeLessThanOrEqual(SAME_STOP_M / 2);
    expect(report.snaps.length).toBeGreaterThan(0);
    for (const snap of report.snaps) expect(snap.metres, snap.name).toBeLessThanOrEqual(600);
  });

  test('marks exact only the manual pins that cite an OSM bus stop, platform or bus station, or a rider or the owner at the stop', () => {
    const { elements } = read('data/raw/overpass.json') as { elements: SlimElement[] };
    const isBusOrPlatform = busStopFilter(elements);
    const real = new Set(elements.filter((e) => e.tags.amenity === 'bus_station' || isBusOrPlatform(e)).map((e) => `osm ${e.type} ${e.id}`));
    for (const s of manualStops.filter(pinned)) expect(!!s.exact, s.name).toBe(real.has(s.source) || placedByHand(s.source));
  });

  test('takes every manual coordinate from an OSM feature it cites by id, or from a rider or the owner at the stop (stop-location issue)', () => {
    const { elements } = read('data/raw/overpass.json') as { elements: SlimElement[] };
    const snapshot = new Map(elements.map((e) => [`${e.type} ${e.id}`, e]));
    for (const s of manualStops.filter(pinned).filter((x) => !placedByHand(x.source))) {
      const id = /^osm ((node|way|relation) \d+)$/.exec(s.source)?.[1];
      expect(id, `${s.name}: source "${s.source}"`).toBeDefined();
      const el = snapshot.get(id!);
      if (el?.lat !== undefined && el.lon !== undefined) expect(haversine(s, { lat: el.lat, lon: el.lon }), `${s.name} → ${s.source}`).toBeLessThan(50);
    }
  });

  test('cites a source and a date for every correction, and a source for every gap', () => {
    for (const c of read('data/manual/corrections.json') as Correction[]) {
      expect(c.source, JSON.stringify(c)).toMatch(/\S/);
      expect(c.date, c.source).toMatch(ISO_DATE);
    }
    for (const g of read('data/manual/gaps.json') as Gap[]) expect(g.source, g.between.join(' > ')).toMatch(/\S/);
  });

  test('takes every MangaluruBus route still running under its own number, and credits the snapshot it came from', () => {
    const { network } = build();
    const current = network.routes.filter((r) => r.numberConfidence === 'current').map((r) => r.number);
    const discontinued = new Set(
      (read('data/manual/corrections.json') as { type: string; routeId?: string }[]).flatMap((c) => (c.type === 'discontinue' ? [c.routeId!.toUpperCase()] : [])),
    );
    expect(current).toEqual(expect.arrayContaining(mbus.routes.map((r) => r.name).filter((n) => !discontinued.has(n.toUpperCase()))));
    const entry = (read('data/raw/manifest.json') as { sources: { name: string; sha256: string; file?: string }[] }).sources.find((s) => s.name === MBUS_SOURCE);
    expect(entry?.file).toBe(MBUS_FILE);
    expect(sha256(readFileSync(path.join(ROOT, 'data/raw', MBUS_FILE), 'utf8'))).toBe(entry!.sha256);
    expect(network.sources.map((s) => s.name)).toContain(MBUS_SOURCE);
  });

  test('adds every ksrtc.json route as a KSRTC route that cites its source', () => {
    const ksrtc = read('data/manual/ksrtc.json') as ManualRoute[];
    const routes = build().network.routes.filter((r) => r.operator === 'ksrtc');
    expect(ksrtc.length).toBeGreaterThan(0);
    expect(routes.map((r) => r.number).sort()).toEqual(ksrtc.map((k) => k.number).sort());
    for (const k of ksrtc) {
      expect(k.source, k.number).toMatch(/https:\/\/\S+/);
      expect(k.source, k.number).not.toMatch(/kempubus/i);
    }
  });

  test('keeps the published first and last stop of every KSRTC route', () => {
    const { stops, routes } = build().network;
    const names = (id: string) => {
      const s = stops.find((x) => x.id === id)!;
      return [s.name.en, ...s.aliases].map((n) => n.toLowerCase());
    };
    for (const k of read('data/manual/ksrtc.json') as ManualRoute[]) {
      const r = routes.find((x) => x.operator === 'ksrtc' && x.number === k.number)!;
      expect(names(r.from), k.number).toContain(k.stops[0].toLowerCase());
      expect(names(r.to), k.number).toContain(k.stops[k.stops.length - 1].toLowerCase());
    }
  });

  test('snapshots every KSRTC source into data/raw/ and credits it in network.json', () => {
    const cited = [...(read('data/manual/ksrtc.json') as ManualRoute[]), ...(read('data/manual/timings.json') as { source: string }[])];
    const credited = build().network.sources.map((s) => s.url);
    for (const { source } of cited) {
      const entry = manifestEntry(source);
      expect(entry?.file, source).toBeDefined();
      expect(sha256(snapshot(source))).toBe(entry!.sha256);
      expect(credited).toContain(entry!.url);
    }
  });

  test('claims departure days only where its source states them', () => {
    const stated = { daily: /\b(daily (trips|services|departures)|every day)\b/i, weekdays: /\b(weekdays|monday to (friday|saturday))\b/i, sundays: /\bsundays?\b/i };
    for (const t of read('data/manual/timings.json') as Partial<Timing>[]) {
      if (t.days) expect(snapshot(t.source!), `${t.routeId} from ${t.fromStopId}`).toMatch(stated[t.days]);
    }
  });

  test('runs 42 and 43 on to Kotekar, Beeri and Talapady and 43 to Kinya, and ends no route numbered 48 at Talapady', () => {
    const { routes } = build().network;
    const via = ['thokkottu', 'kotekar', 'beeri', 'talapady'];
    expect(routes.find((r) => r.number === '42')!.stopIds).toEqual(expect.arrayContaining(via));
    expect(routes.find((r) => r.number === '43')!.stopIds).toEqual(expect.arrayContaining([...via, 'kinya']));
    expect(routes.filter((r) => r.number === '48' && [r.from, r.to].includes('talapady'))).toEqual([]);
  });

  test('offers 42 and 43 from Talapady to Kankanady, never 48: the buses carry the old numbers', () => {
    const { network } = build();
    const talapady = network.stops.find((s) => s.id === 'talapady')!;
    const numbers = plan(network, talapady, { stopId: 'kankanady' }).flatMap((t) =>
      t.legs.flatMap((l) => (l.kind === 'ride' ? [network.routes.find((r) => r.id === l.routeId)!.number] : [])),
    );
    expect(numbers).toEqual(expect.arrayContaining(['42', '43']));
    expect(numbers).not.toContain('48');
  });

  test('carries the switched-on KSRTC timetable in the committed network.json, credited to KSRTC (#176)', () => {
    expect((read('data/manual/sources.json') as ManualSources).ksrtcTimetable.permitted).toBe(true);
    expect(buildData().network).toBe(readFileSync(path.join(ROOT, NETWORK_FILE), 'utf8'));
    const { network, report } = build();
    expect(network.sources).toContainEqual(expect.objectContaining({ url: TIMETABLE_URL, licence: 'Timings: KSRTC (ksrtc.karnataka.gov.in)' }));
    expect(report.timetable?.rows).toBe(542);
  });

  test('shows the timetable departures of the Mudipu route as "Next:" at the KSRTC stand, and only there (#178)', () => {
    const { network, report } = build();
    const mudipu = network.routes.find((r) => r.operator === 'ksrtc' && r.number === 'Mudipu')!;
    const now = new Date('2026-12-09T10:00:00+05:30');
    setLang('en');
    expect(timing(mudipu, 'ksrtc-bus-stand', now)).toMatch(/^Next: 10:10, 10:20\b/);
    expect(timing(mudipu, 'thokkottu', now)).not.toMatch(/Next/);
    const tabled = network.routes.flatMap((r) => (r.departures ?? []).filter((d) => d.source === TIMETABLE_SOURCE));
    expect(new Set(tabled.map((d) => d.fromStopId))).toEqual(new Set(['ksrtc-bus-stand']));
    expect(report.timetable!.matched).toBeGreaterThanOrEqual(179);
  });

  test('matches the Palali rows via Nanthur to the Polali route because it runs through Nanthoor (#178)', () => {
    const { network, report } = build();
    expect(network.routes.find((r) => r.id === 'polali')!.stopIds).toContain('nanthoor');
    expect(report.timetable!.unmatched.filter((u) => u.via === 'Nanthur')).toEqual([]);
    expect(report.timetable!.conflicts).toContainEqual(expect.objectContaining({ route: 'polali', stop: 'ksrtc-bus-stand', dropped: `${TIMETABLE_SOURCE} (2025-06-25): 07:00, 17:00` }));
  });

  test('builds the Nanthoor stop from the OSM place with its Kannada name, so search lists it once (#180)', () => {
    const { stops, places } = build().network;
    expect(stops.find((s) => s.id === 'nanthoor')!.name).toEqual({ en: 'Nanthoor', kn: 'ನಂತೂರು' });
    expect(places.filter((p) => p.name === 'Nanthoor')).toEqual([]);
  });

  test('runs every timetable route along stops another route already runs in that order, up to its destination (#178)', () => {
    const { routes } = build().network;
    const fromTable = (read('data/manual/ksrtc.json') as ManualRoute[]).filter((k) => k.source.includes(TIMETABLE_URL));
    const own = new Set(fromTable.map((k) => k.number));
    const hops = (ids: string[]) => ids.slice(1).map((id, i) => `${ids[i]} > ${id}`);
    const known = new Set(routes.filter((r) => !(r.operator === 'ksrtc' && own.has(r.number))).flatMap((r) => [...hops(r.stopIds), ...hops([...r.stopIds].reverse())]));
    const rowNamesLast = (k: ManualRoute) => {
      const last = k.stops[k.stops.length - 1];
      return last.includes(k.number) || k.source.includes(`Via ${last}`);
    };
    expect(fromTable.filter((k) => !rowNamesLast(k)).map((k) => k.number)).toContain('Kasaragod');
    for (const k of fromTable) {
      const r = routes.find((x) => x.operator === 'ksrtc' && x.number === k.number)!;
      expect(r.stopIds, k.number).toHaveLength(k.stops.length);
      for (const hop of hops(rowNamesLast(k) ? r.stopIds.slice(0, -1) : r.stopIds)) expect(known, `${k.number}: ${hop}`).toContain(hop);
    }
  });

  test('leaves a fetched KSRTC timetable out of sources and version while the flag is false (#142)', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'kb-ksrtc-'));
    try {
      cpSync(path.join(ROOT, 'data'), path.join(root, 'data'), { recursive: true });
      cpSync(path.join(ROOT, NETWORK_FILE), path.join(root, NETWORK_FILE));
      writeFileSync(path.join(root, 'data/manual/sources.json'), JSON.stringify({ ksrtcTimetable: { permitted: false } }));
      const before = buildData(root).network;
      const withEntry = { sources: [...manifest.sources, { name: 'KSRTC', url: TIMETABLE_URL, licence: 'Timings: KSRTC (ksrtc.karnataka.gov.in)', fetched: '2099-01-01', sha256: '0', file: KSRTC_FILE }] };
      writeFileSync(path.join(root, 'data/raw/manifest.json'), JSON.stringify(withEntry));
      expect(buildData(root).network).toBe(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('writes the same network.json and report.md on every run', () => {
    const [a, b] = [buildData(), buildData()];
    expect(a.network === b.network && a.report === b.report).toBe(true);
  });

  test('keeps every place id a build without the Mangalore India blog has, so saved places still resolve (#283)', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'kb-blog-'));
    try {
      cpSync(path.join(ROOT, 'data'), path.join(root, 'data'), { recursive: true });
      cpSync(path.join(ROOT, NETWORK_FILE), path.join(root, NETWORK_FILE));
      writeFileSync(path.join(root, 'data/raw', BLOG_FILE), '[]');
      const without = build(root).network;
      const data = indexNetwork(build().network);
      const saved = [...without.places.map((p) => p.id), ...Object.keys(without.moved.place)];
      expect(saved.filter((id) => currentId(data, 'place', id) === undefined)).toEqual([]);
      expect(currentId(data, 'place', '13')).toBe('adyapadi');
      expect(currentId(data, 'place', '440')).toBe('urva');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('places.json (#203)', { timeout: BUILD_TIMEOUT_MS }, () => {
  const ROUNDED_LAT_LON_M = 2;

  test('lists Shetty Lunch Home as a restaurant with its nearest stops, and search finds it', () => {
    const { places } = build().places;
    const shetty = places.find((p) => p.id === 'w1567295893')!;
    expect(shetty).toMatchObject({ name: 'shetty lunch home', kind: 'restaurant', lat: 12.87071, lon: 74.84749 });
    expect(shetty.nearStopIds.length).toBeGreaterThan(0);
    for (const q of ['shetty lunch home', 'shetty lunch']) expect(searchPlaces(places, q)[0].id, q).toBe('w1567295893');
  });

  test('puts every place within 800 m of its stops, nearest first, under a unique id', () => {
    const { network, places } = build();
    const stops = new Map(network.stops.map((s) => [s.id, s]));
    expect(new Set(places.places.map((p) => p.id)).size).toBe(places.places.length);
    for (const p of places.places) {
      const metres = p.nearStopIds.map((id) => haversine(p, stops.get(id)!));
      expect(metres.length, p.id).toBeGreaterThan(0);
      expect(Math.max(...metres), p.id).toBeLessThanOrEqual(800);
      for (let i = 1; i < metres.length; i++) expect(metres[i], p.id).toBeGreaterThan(metres[i - 1] - ROUNDED_LAT_LON_M);
    }
  });

  test('repeats no stop or network place, nor itself, under the same name within 150 m', () => {
    const { network, places } = build();
    const all = [...network.stops.map((s) => ({ ...s, name: s.name.en })), ...network.places, ...places.places];
    const byName = new Map<string, typeof all>();
    for (const q of all) {
      const key = normalise(q.name);
      const group = byName.get(key);
      if (group) group.push(q);
      else byName.set(key, [q]);
    }
    for (const p of places.places) {
      const same = byName.get(normalise(p.name))!.filter((q) => q.id !== p.id && haversine(p, q) <= SAME_STOP_M);
      expect(same.map((q) => q.id), p.id).toEqual([]);
    }
  });

  test('is the committed places.json, and leaves network.json and its sources as committed', () => {
    const built = buildData();
    expect(built.places).toBe(readFileSync(path.join(ROOT, PLACES_FILE), 'utf8'));
    expect(built.network).toBe(readFileSync(path.join(ROOT, NETWORK_FILE), 'utf8'));
    expect(build().network.sources.map((s) => s.name)).not.toContain('OpenStreetMap places via Overpass API');
  });
});
