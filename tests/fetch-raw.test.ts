import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  BBOX,
  FILES,
  KEPT_TAGS,
  LANDMARK_AMENITIES,
  MIN_PLACES,
  PLACES_SOURCE,
  USER_AGENT,
  buildOverpassQuery,
  buildPlacesQuery,
  busStopFilter,
  fetchWithRetry,
  isBusStop,
  parseOverpassResponse,
  parsePlacesResponse,
  run,
  serializeOverpass,
  slimOverpassElements,
  utcDate,
} from '../scripts/fetch-raw';

const BOX = '(12.7,74.78,13.15,75.1)';

describe('buildOverpassQuery', () => {
  const q = buildOverpassQuery();

  test('covers the suburbs the city and KSRTC routes reach, in Overpass order (south, west, north, east)', () => {
    expect(BBOX).toEqual({ south: 12.7, west: 74.78, north: 13.15, east: 75.1 });
    expect(q).toContain(BOX);
  });

  test('applies the bbox to every statement', () => {
    const statements = q.split('\n').filter((l) => /^\s*(nwr|node)\[/.test(l));
    expect(statements.length).toBeGreaterThanOrEqual(10);
    for (const s of statements) expect(s).toContain(BOX);
  });

  test('asks for bus stops, platforms, stations and bus stations as nodes, ways and relations', () => {
    expect(q).toContain('nwr["highway"="bus_stop"]');
    expect(q).toContain('nwr["public_transport"~"^(platform|station)$"]');
    expect(q).toContain('nwr["amenity"="bus_station"]');
  });

  test('asks for named places and the landmark tag list', () => {
    expect(q).toContain('node["place"]["name"]');
    expect(LANDMARK_AMENITIES).toEqual([
      'hospital',
      'college',
      'university',
      'school',
      'place_of_worship',
      'marketplace',
      'cinema',
      'townhall',
      'police',
    ]);
    expect(q).toContain(`nwr["amenity"~"^(${LANDMARK_AMENITIES.join('|')})$"]["name"]`);
    expect(q).toContain('nwr["tourism"]["name"]');
    expect(q).toContain('nwr["shop"="mall"]["name"]');
    expect(q).toContain('nwr["railway"="station"]["name"]');
    expect(q).toContain('nwr["aeroway"="aerodrome"]["name"]');
    expect(q).toContain('nwr["leisure"~"^(park|stadium)$"]["name"]');
    expect(q).toContain('nwr["historic"]["name"]');
  });

  test('asks for named junctions and keeps their junction tag', () => {
    expect(q).toContain('nwr["junction"]["name"]');
    expect(KEPT_TAGS).toContain('junction');
  });

  test('returns JSON with centres for ways and relations', () => {
    expect(q).toMatch(/^\[out:json\]/);
    expect(q).toContain('out center;');
  });

  test('accepts a different bbox', () => {
    expect(buildOverpassQuery({ south: 1, west: 2, north: 3, east: 4 })).toContain('(1,2,3,4)');
  });
});

describe('buildPlacesQuery (#203)', () => {
  const q = buildPlacesQuery();

  test('asks for every named amenity, shop, office, healthcare, craft, tourism, leisure, club and building in the bbox', () => {
    for (const k of ['amenity', 'shop', 'office', 'healthcare', 'craft', 'tourism', 'leisure', 'club', 'building']) expect(q).toContain(`nwr["${k}"]["name"]${BOX};`);
    expect(q).toMatch(/^\[out:json\]/);
    expect(q).toContain('out center;');
  });

  test('leaves the network query as it was', () => {
    expect(buildOverpassQuery()).not.toContain('"craft"');
  });
});

describe('parsePlacesResponse (#203)', () => {
  const named = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ type: 'way', id: i + 1, center: { lat: 12.87, lon: 74.84 }, tags: { name: `Place ${i}`, 'name:kn': 'ಸ್ಥಳ', amenity: 'restaurant', building: 'yes', cuisine: 'regional' } }));

  test('keeps names, kind tags and one position per element', () => {
    const { elements, bbox } = parsePlacesResponse({ elements: named(MIN_PLACES) });
    expect(bbox).toEqual(BBOX);
    expect(elements[0]).toEqual({ type: 'way', id: 1, lat: 12.87, lon: 74.84, tags: { name: 'Place 0', 'name:kn': 'ಸ್ಥಳ', amenity: 'restaurant', building: 'yes' } });
  });

  test('throws on thin results and on a runtime-error remark', () => {
    expect(() => parsePlacesResponse({ elements: named(MIN_PLACES - 1) })).toThrow(/only 999 named places/);
    expect(() => parsePlacesResponse({ remark: 'runtime error: Query timed out', elements: named(MIN_PLACES) })).toThrow(/timed out/);
  });
});

describe('slimOverpassElements', () => {
  test('keeps only name tags and kind tags, plus position, in a stable order', () => {
    const out = slimOverpassElements([
      { type: 'way', id: 2, center: { lat: 12.8, lon: 74.9 }, tags: { amenity: 'bus_station', name: 'Service' } },
      {
        type: 'node',
        id: 5,
        lat: 12.9,
        lon: 74.8,
        tags: {
          highway: 'bus_stop',
          name: 'Urwa Store',
          'name:kn': 'ಊರ್ವಾ ಸ್ಟೋರ್',
          'name:ta': 'x',
          operator: 'KSRTC',
          source: 'survey',
          alt_name: 'Urwa',
        },
      },
      { type: 'node', id: 3, lat: 12.7, lon: 74.7 },
    ]);
    expect(out).toEqual([
      { type: 'node', id: 3, lat: 12.7, lon: 74.7, tags: {} },
      {
        type: 'node',
        id: 5,
        lat: 12.9,
        lon: 74.8,
        tags: { highway: 'bus_stop', name: 'Urwa Store', 'name:kn': 'ಊರ್ವಾ ಸ್ಟೋರ್', alt_name: 'Urwa' },
      },
      { type: 'way', id: 2, lat: 12.8, lon: 74.9, tags: { amenity: 'bus_station', name: 'Service' } },
    ]);
  });

  test('kept tags include every name variant and kind tag from the issue', () => {
    for (const k of [
      'name',
      'name:en',
      'name:kn',
      'name:hi',
      'alt_name',
      'old_name',
      'highway',
      'public_transport',
      'amenity',
      'place',
      'tourism',
      'shop',
      'railway',
      'aeroway',
      'leisure',
      'historic',
    ])
      expect(KEPT_TAGS).toContain(k);
  });

  test('is deterministic regardless of input order', () => {
    const a = { type: 'node', id: 1, lat: 1, lon: 2, tags: { highway: 'bus_stop' } };
    const b = { type: 'node', id: 2, lat: 3, lon: 4, tags: { highway: 'bus_stop' } };
    expect(slimOverpassElements([b, a])).toEqual(slimOverpassElements([a, b]));
  });
});

describe('serializeOverpass', () => {
  test('pretty-prints small output and minifies large output', () => {
    const small = { elements: [{ id: 1 }] };
    expect(serializeOverpass(small)).toContain('\n  ');
    const big = {
      elements: Array.from({ length: 60000 }, (_, i) => ({
        type: 'node',
        id: i,
        lat: 12.123456,
        lon: 74.123456,
        tags: { name: 'x' },
      })),
    };
    const s = serializeOverpass(big);
    expect(s).not.toContain('\n  ');
    expect(JSON.parse(s)).toEqual(big);
  });
});

describe('fetchWithRetry', () => {
  const res = (status: number) => new Response('body', { status });
  const noSleep = async () => {};

  test('sends the generic user agent and returns on success', async () => {
    const f = vi.fn().mockResolvedValue(res(200));
    const r = await fetchWithRetry('https://example.test/a', {}, { fetchImpl: f, sleep: noSleep });
    expect(r.status).toBe(200);
    expect(f.mock.calls[0][1].headers['User-Agent']).toBe(USER_AGENT);
    expect(USER_AGENT).toBe('mangalore-bus-data/0.1 (+https://github.com/2002Bishwajeet/mangalore-bus)');
  });

  test('retries once on 429 or 5xx after a pause', async () => {
    const sleep = vi.fn(noSleep);
    const f = vi.fn().mockResolvedValueOnce(res(429)).mockResolvedValueOnce(res(200));
    const r = await fetchWithRetry('https://example.test/a', {}, { fetchImpl: f, sleep });
    expect(r.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  test('fails loudly after one retry, and does not retry a 404', async () => {
    const f = vi.fn().mockResolvedValue(res(503));
    await expect(fetchWithRetry('https://example.test/a', {}, { fetchImpl: f, sleep: noSleep })).rejects.toThrow(/503/);
    expect(f).toHaveBeenCalledTimes(2);
    const g = vi.fn().mockResolvedValue(res(404));
    await expect(fetchWithRetry('https://example.test/a', {}, { fetchImpl: g, sleep: noSleep })).rejects.toThrow(/404/);
    expect(g).toHaveBeenCalledTimes(1);
  });
});

test('file names and date helper', () => {
  expect(FILES.wikipedia).toBe('wikipedia-mangaluru-city-bus-routes.html');
  expect(FILES.csv).toBe('mangalore-bus-routes.csv');
  expect(FILES.overpass).toBe('overpass.json');
  expect(FILES.places).toBe('overpass-places.json');
  expect(FILES.manifest).toBe('manifest.json');
  expect(utcDate(new Date('2026-12-08T23:59:59Z'))).toBe('2026-12-08');
});

describe('isBusStop', () => {
  const at = (tags: Record<string, string>, lat = 12.9, lon = 74.85) => ({ type: 'node', id: 1, lat, lon, tags });
  const surathkalStation = { lat: 12.9902433, lon: 74.8053518 };
  const mulkiStation = { lat: 13.068958, lon: 74.8052727 };
  const ullalStation = { lat: 12.7923655, lon: 74.8548862 };
  const stations = [surathkalStation, mulkiStation, ullalStation];

  test('counts highway=bus_stop and bus platforms, not rail platforms', () => {
    expect(isBusStop(at({ highway: 'bus_stop' }), stations)).toBe(true);
    expect(isBusStop(at({ public_transport: 'platform' }), stations)).toBe(true);
    expect(isBusStop(at({ public_transport: 'platform', bus: 'yes', railway: 'platform' }), stations)).toBe(true);
    expect(isBusStop(at({ public_transport: 'platform', railway: 'platform' }), stations)).toBe(false);
    expect(isBusStop(at({ public_transport: 'station' }), stations)).toBe(false);
    expect(isBusStop(at({ amenity: 'hospital' }), stations)).toBe(false);
  });

  test('a platform tagged train, tram, ferry or railway is a bus stop only with bus=yes', () => {
    for (const mode of ['train', 'tram', 'ferry']) {
      expect(isBusStop(at({ public_transport: 'platform', [mode]: 'yes' }), []), mode).toBe(false);
      expect(isBusStop(at({ public_transport: 'platform', [mode]: 'yes', bus: 'yes' }), []), `${mode} + bus`).toBe(true);
    }
    expect(isBusStop(at({ public_transport: 'platform', railway: 'platform' }), [])).toBe(false);
  });

  test('an untagged platform within 100 m of a railway=station is a railway platform', () => {
    expect(isBusStop(at({ public_transport: 'platform' }, 12.7928655, 74.8548862), stations)).toBe(false);
    expect(isBusStop(at({ public_transport: 'platform' }, 12.7943655, 74.8548862), stations)).toBe(true);
    expect(isBusStop(at({ public_transport: 'platform', bus: 'yes' }, 12.7928655, 74.8548862), stations)).toBe(true);
    expect(isBusStop(at({ highway: 'bus_stop' }, 12.7928655, 74.8548862), stations)).toBe(true);
  });

  const reviewWays = [
    { type: 'way', id: 1468433934, lat: 12.9918397, lon: 74.8051943, tags: { name: 'Surathkal', public_transport: 'platform', train: 'yes' } },
    { type: 'way', id: 1533003548, lat: 13.0678583, lon: 74.8049276, tags: { name: 'Mulki', public_transport: 'platform', train: 'yes' } },
    { type: 'way', id: 1533776607, lat: 12.7923783, lon: 74.8549649, tags: { name: 'Ullal', public_transport: 'platform', train: 'yes' } },
    { type: 'way', id: 1533776616, lat: 12.7924238, lon: 74.8551969, tags: { name: 'Ullal', public_transport: 'platform', train: 'yes' } },
  ];

  test('the four railway platform ways from the PR #17 review are not bus stops', () => {
    for (const w of reviewWays) expect(isBusStop(w, stations), `way ${w.id}`).toBe(false);
  });

  test('the Ullal ways stay out without the train tag too: they are next to the station', () => {
    const untagged = reviewWays.slice(2).map((w) => ({ ...w, tags: { name: w.tags.name, public_transport: 'platform' } }));
    for (const w of untagged) expect(isBusStop(w, stations), `way ${w.id}`).toBe(false);
  });

  test('busStopFilter takes the railway stations from the same elements', () => {
    const station = { type: 'node', id: 9, ...ullalStation, tags: { name: 'Ullal', railway: 'station' } };
    const platform = { type: 'way', id: 1533776607, lat: 12.7923783, lon: 74.8549649, tags: { name: 'Ullal', public_transport: 'platform' } };
    expect([platform].filter(busStopFilter([platform]))).toEqual([platform]);
    expect([station, platform].filter(busStopFilter([station, platform]))).toEqual([]);
  });

  test('keeps the mode tags that tell platforms apart', () => {
    for (const k of ['train', 'tram', 'ferry', 'bus', 'railway']) expect(KEPT_TAGS).toContain(k);
  });
});

describe('parseOverpassResponse', () => {
  const stops = (n: number, tags: Record<string, string>) =>
    Array.from({ length: n }, (_, i) => ({ type: 'node', id: i + 1, lat: 12.9, lon: 74.8, tags }));

  test('counts bus_stop plus bus platforms toward the minimum', () => {
    const r = parseOverpassResponse({ elements: [...stops(30, { highway: 'bus_stop' }), ...stops(30, { public_transport: 'platform' }).map((e) => ({ ...e, id: e.id + 100 }))] });
    expect(r.busStops).toBe(60);
  });

  test('does not count railway platforms toward the minimum', () => {
    const r = parseOverpassResponse({
      elements: [
        ...stops(50, { highway: 'bus_stop' }),
        ...stops(5, { public_transport: 'platform', train: 'yes' }).map((e) => ({ ...e, id: e.id + 100 })),
        ...stops(5, { public_transport: 'platform' }).map((e) => ({ ...e, id: e.id + 200 })),
        { type: 'node', id: 300, lat: 12.9, lon: 74.8, tags: { name: 'X', railway: 'station' } },
      ],
    });
    expect(r.busStops).toBe(50);
  });

  test('throws when too few bus stops', () => {
    expect(() => parseOverpassResponse({ elements: stops(49, { highway: 'bus_stop' }) })).toThrow(/only 49 bus stops/);
  });

  test('throws on a runtime-error remark even with enough stops', () => {
    expect(() =>
      parseOverpassResponse({ remark: 'runtime error: Query timed out in "query" at line 3', elements: stops(80, { highway: 'bus_stop' }) }),
    ).toThrow(/timed out/);
  });
});

describe('run', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('writes nothing when a later source fails', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fetch-raw-'));
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const stubs = vi.fn(async (url: string) => {
      if (url.includes('wikipedia')) return json({ parse: { title: 'T', revid: 1, text: '<table></table>' } });
      if (url.includes('githubusercontent')) return new Response('a,b\n1,2\n');
      return json({ remark: 'runtime error: Query timed out', elements: stops80() });
    });
    function stops80() {
      return Array.from({ length: 80 }, (_, i) => ({ type: 'node', id: i + 1, lat: 12.9, lon: 74.8, tags: { highway: 'bus_stop' } }));
    }
    vi.stubGlobal('fetch', stubs);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await expect(run(dir)).rejects.toThrow(/runtime error/);
      expect(await readdir(dir)).toEqual([]);
    } finally {
      log.mockRestore();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('replaces its own manifest entries and keeps the other sources', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fetch-raw-'));
    const entry = (name: string) => ({ name, url: `https://${name}`, licence: 'x', fetched: '2026-11-01', sha256: 'old' });
    const sources = [entry('Wikipedia: Mangaluru City Bus routes'), { ...entry('News Karnataka'), file: 'news.txt' }, entry('MangaluruBus (mangaluru-bus.in)')];
    await writeFile(path.join(dir, FILES.manifest), JSON.stringify({ sources }));
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const node = (i: number, tags: Record<string, string>) => ({ type: 'node', id: i + 1, lat: 12.9, lon: 74.8, tags });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: { body?: string }) => {
        if (url.includes('wikipedia')) return json({ parse: { title: 'T', revid: 1, text: '<table></table>' } });
        if (url.includes('githubusercontent')) return new Response('a,b\n1,2\n');
        if (decodeURIComponent(init.body ?? '').includes('"craft"')) return json({ elements: Array.from({ length: MIN_PLACES }, (_, i) => node(i, { name: `P${i}`, shop: 'yes' })) });
        return json({ elements: Array.from({ length: 80 }, (_, i) => node(i, { highway: 'bus_stop' })) });
      }),
    );
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await run(dir);
      const after = JSON.parse(await readFile(path.join(dir, FILES.manifest), 'utf8')).sources as { name: string; sha256: string }[];
      expect(after.map((s) => s.name)).toEqual([...sources.map((s) => s.name), 'mrkushalsm/Mangalore-Bus-Routes bus-data.csv', 'OpenStreetMap via Overpass API', PLACES_SOURCE]);
      expect(after[0].sha256).not.toBe('old');
      expect(after.slice(1, 3)).toEqual(sources.slice(1));
    } finally {
      log.mockRestore();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
