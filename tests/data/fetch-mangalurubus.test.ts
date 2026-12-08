import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { compact, MBUS_FILE, MBUS_SOURCE, PATHS, PAUSE_MS, pageRoutes, run, type PageRoute } from '../../scripts/fetch-mangalurubus';
import { USER_AGENT } from '../../scripts/fetch-raw';

const place = (uuid: string, name: string) => ({ uuid, location_name: name, address: '', url_slug: name.toLowerCase().replace(/\W+/g, '-') });
const stop = (order: number, uuid: string, name: string, at?: [number, number], description = '') => ({
  order,
  location: place(uuid, name),
  default_bus_stop: at ? { stop_description: description, is_two_way: true, coordinates: { latitude: at[0], longitude: at[1] } } : null,
});
const route = (uuid: string, name: string, stops: ReturnType<typeof stop>[]): PageRoute => ({
  uuid,
  route_name: name,
  has_local: true,
  has_govt: false,
  has_express: false,
  direction: 'both',
  route_stops: stops,
});
const page = (routes: PageRoute[]) =>
  `<!DOCTYPE html><html><body><div id="app" data-page="${JSON.stringify({ component: 'AllRoutesPage', props: { routes } })
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')}"></div></body></html>`;

const bank = stop(0, 'p-bank', 'State Bank', [12.8634484, 74.836904], 'Private Bus Stand');
const r42 = route('r-42', '42', [stop(3, 'p-tala', 'Talapady'), stop(2, 'p-thok', 'Thokkottu'), bank]);
const r1A = route('r-1a', '1A', [bank, stop(1, 'p-lal', "Lalbagh's Junction")]);
const r10A = route('r-10a', '10A', [bank, stop(1, 'p-tala', 'Talapady')]);

describe('pageRoutes', () => {
  test('reads the routes from the HTML-escaped data-page attribute', () => {
    expect(pageRoutes(page([r1A]))).toEqual([r1A]);
  });

  test('throws on a page without route data', () => {
    expect(() => pageRoutes('<html><body>Maintenance</body></html>')).toThrow(/no data-page routes/);
  });
});

describe('compact', () => {
  const snapshot = compact([
    { path: '/all-routes', routes: [r42, r1A] },
    { path: '/routes-search/1', routes: [r1A, r10A] },
  ]);

  test('keeps each route once, with the first page that listed it and its places in stop order', () => {
    expect(snapshot.routes.map((r) => [r.name, r.foundBy, r.placeIds])).toEqual([
      ['1A', '/all-routes', ['p-bank', 'p-lal']],
      ['10A', '/routes-search/1', ['p-bank', 'p-tala']],
      ['42', '/all-routes', ['p-bank', 'p-thok', 'p-tala']],
    ]);
    expect(snapshot.routes[0]).toMatchObject({ id: 'r-1a', local: true, govt: false, express: false, direction: 'both' });
  });

  test('keeps each place once, with bus-stop coordinates only where the site has them', () => {
    expect(snapshot.places).toEqual([
      { id: 'p-lal', name: "Lalbagh's Junction", slug: 'lalbagh-s-junction' },
      { id: 'p-bank', name: 'State Bank', slug: 'state-bank', busStop: { lat: 12.8634484, lon: 74.836904, description: 'Private Bus Stand', twoWay: true } },
      { id: 'p-tala', name: 'Talapady', slug: 'talapady' },
      { id: 'p-thok', name: 'Thokkottu', slug: 'thokkottu' },
    ]);
  });

  test('writes the same snapshot whatever order the pages list the routes in', () => {
    const reordered = compact([{ path: '/all-routes', routes: [r1A, r42] }, { path: '/routes-search/1', routes: [r10A] }]);
    expect(JSON.stringify(reordered)).toBe(JSON.stringify(snapshot));
  });
});

describe('run', () => {
  afterEach(() => vi.unstubAllGlobals());
  const quiet = () => vi.spyOn(console, 'log').mockImplementation(() => {});

  test('asks /all-routes and the 36 one-character searches, one a second, with the generic user agent', () => {
    expect(PATHS).toHaveLength(37);
    expect(PATHS.slice(0, 3)).toEqual(['/all-routes', '/routes-search/0', '/routes-search/1']);
    expect(PATHS[36]).toBe('/routes-search/Z');
    expect(PAUSE_MS).toBe(1000);
  });

  test('writes the snapshot and adds its manifest entry next to the other sources', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fetch-mbus-'));
    const kept = { name: 'News Karnataka: KSRTC', url: 'https://n', licence: '©', fetched: '2026-12-08', sha256: 'x', file: 'n.txt' };
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify({ sources: [kept] }));
    const fetchImpl = vi.fn(async (url: string, _init?: { headers: Record<string, string> }) => new Response(page(url.endsWith('/all-routes') ? [r42, r1A] : url.endsWith('/1') ? [r10A] : [])));
    const sleep = vi.fn(async () => {});
    const log = quiet();
    try {
      const snapshot = await run(dir, { fetchImpl, sleep });
      expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(PATHS.map((p) => `https://mangaluru-bus.in${p}`));
      expect(fetchImpl.mock.calls[0][1]!.headers['User-Agent']).toBe(USER_AGENT);
      expect(sleep.mock.calls).toEqual(PATHS.slice(1).map(() => [PAUSE_MS]));
      expect(JSON.parse(await readFile(path.join(dir, MBUS_FILE), 'utf8'))).toEqual(snapshot);
      expect(snapshot.routes.map((r) => r.name)).toEqual(['1A', '10A', '42']);
      const { sources } = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
      expect(sources).toEqual([kept, expect.objectContaining({ name: MBUS_SOURCE, url: 'https://mangaluru-bus.in/', file: MBUS_FILE })]);
      expect(log.mock.calls[0][0]).toMatch(/3 routes \(2 from \/all-routes, 1 only from \/routes-search\), 4 places, 1 with bus-stop coordinates/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('retries a failing page with a doubling pause, then writes nothing', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fetch-mbus-'));
    const fetchImpl = vi.fn(async (url: string) => (url.endsWith('/A') ? new Response('busy', { status: 503 }) : new Response(page([r1A]))));
    const sleep = vi.fn(async () => {});
    try {
      await expect(run(dir, { fetchImpl, sleep })).rejects.toThrow(/503/);
      expect(fetchImpl.mock.calls.filter(([url]) => url.endsWith('/A'))).toHaveLength(4);
      expect(sleep.mock.calls.slice(-3)).toEqual([[5000], [10000], [20000]]);
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
