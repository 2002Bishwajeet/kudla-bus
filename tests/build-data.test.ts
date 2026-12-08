import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { build, buildData, ROOT } from '../scripts/build-data';
import { SAME_STOP_M, type ManualStop } from '../scripts/data/match';
import { ISO_DATE, type Correction, type ManualData, type ManualRoute } from '../scripts/data/merge';
import { busStopFilter, sha256, type SlimElement } from '../scripts/fetch-raw';
import { haversine, type LatLon } from '../src/routing/geo';

const read = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const manualStops = read('data/manual/stops.json') as ManualData['stops'];
const survey = /^survey:#\d+$/;
const pinned = (s: ManualData['stops'][number]): s is ManualStop => 'lat' in s;
/** Routes with 5 or more located stops on main before #50. */
const ROUTES_FIVE_STOPS_BEFORE = 75;

describe('npm run data:build', () => {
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

  test('keeps every name that needs a hand-collected location on its routes, in place between located stops', () => {
    const { network, report } = build();
    const shown = new Set(network.routes.flatMap((r) => (r.missing ?? []).flatMap((m) => m.names)));
    for (const { name } of report.handCollect) expect(shown, name).toContain(name);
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

  test('puts every stop not marked approx on an OSM bus stop, platform or bus station, moving none more than 600 m', () => {
    const { elements } = read('data/raw/overpass.json') as { elements: SlimElement[] };
    const isBusOrPlatform = busStopFilter(elements);
    const real = elements.filter((e) => e.lat !== undefined && (e.tags.amenity === 'bus_station' || isBusOrPlatform(e))) as (SlimElement & LatLon)[];
    const { network, report } = build();
    // A stop matched by name sits at the centroid of same-name features up to 150 m apart.
    for (const s of network.stops.filter((x) => !x.approx)) expect(Math.min(...real.map((e) => haversine(s, e))), s.id).toBeLessThanOrEqual(SAME_STOP_M / 2);
    expect(report.snaps.length).toBeGreaterThan(0);
    for (const snap of report.snaps) expect(snap.metres, snap.name).toBeLessThanOrEqual(600);
  });

  test('marks exact only the manual pins that cite an OSM bus stop, platform or bus station, or a rider at the stop', () => {
    const { elements } = read('data/raw/overpass.json') as { elements: SlimElement[] };
    const isBusOrPlatform = busStopFilter(elements);
    const real = new Set(elements.filter((e) => e.tags.amenity === 'bus_station' || isBusOrPlatform(e)).map((e) => `osm ${e.type} ${e.id}`));
    for (const s of manualStops.filter(pinned)) expect(!!s.exact, s.name).toBe(real.has(s.source) || survey.test(s.source));
  });

  test('takes every manual coordinate from an OSM feature it cites by id, or from a rider at the stop (stop-location issue)', () => {
    const { elements } = read('data/raw/overpass.json') as { elements: SlimElement[] };
    const snapshot = new Map(elements.map((e) => [`${e.type} ${e.id}`, e]));
    for (const s of manualStops.filter(pinned).filter((x) => !survey.test(x.source))) {
      const id = /^osm ((node|way|relation) \d+)$/.exec(s.source)?.[1];
      expect(id, `${s.name}: source "${s.source}"`).toBeDefined();
      const el = snapshot.get(id!);
      if (el?.lat !== undefined && el.lon !== undefined) expect(haversine(s, { lat: el.lat, lon: el.lon }), `${s.name} → ${s.source}`).toBeLessThan(50);
    }
  });

  test('cites a source and a date for every correction', () => {
    for (const c of read('data/manual/corrections.json') as Correction[]) {
      expect(c.source, JSON.stringify(c)).toMatch(/\S/);
      expect(c.date, c.source).toMatch(ISO_DATE);
    }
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
    const { sources } = read('data/raw/manifest.json') as { sources: { url: string; sha256: string; file?: string }[] };
    const cited = [...(read('data/manual/ksrtc.json') as ManualRoute[]), ...(read('data/manual/timings.json') as { source: string }[])];
    const credited = build().network.sources.map((s) => s.url);
    for (const { source } of cited) {
      const url = /https:\/\/\S+/.exec(source)![0];
      const entry = sources.find((s) => s.url === url);
      expect(entry?.file, url).toBeDefined();
      expect(sha256(readFileSync(path.join(ROOT, 'data/raw', entry!.file!), 'utf8'))).toBe(entry!.sha256);
      expect(credited).toContain(url);
    }
  });

  test('claims no departure days its source leaves unstated', () => {
    for (const t of read('data/manual/timings.json') as { source: string }[]) expect(t.source).not.toMatch(/days not stated/i);
  });

  test('runs routes 42 and 43B (now 48 and 43B) on to Kotekar, Beeri and Talapady, and 43B to Kinya', () => {
    const { routes } = build().network;
    const via = ['thokkottu', 'kotekar', 'beeri', 'talapady'];
    expect(routes.find((r) => r.oldNumber === '42')!.stopIds).toEqual(expect.arrayContaining(via));
    expect(routes.find((r) => r.number === '43B')!.stopIds).toEqual(expect.arrayContaining([...via, 'kinya']));
  });

  test('writes the same network.json and report.md on every run', () => {
    const [a, b] = [buildData(), buildData()];
    expect(a.network === b.network && a.report === b.report).toBe(true);
  });
});
