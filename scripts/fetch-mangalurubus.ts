// Snapshot MangaluruBus (https://mangaluru-bus.in), the main route source, used with its maintainer's permission (#83).
// Run: npm run data:fetch:mbus. Writes data/raw/mangalurubus/network.json and its manifest entry; builds read only those.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodeEntities } from './data/parse';
import { fetchWithRetry, RAW_DIR, sha256, updateManifest, utcDate, type FetchDeps } from './fetch-raw';

export const MBUS_URL = 'https://mangaluru-bus.in';
export const MBUS_FILE = 'mangalurubus/network.json';
export const MBUS_SOURCE = 'MangaluruBus (mangaluru-bus.in)';
export const MBUS_LICENCE = "Used with its maintainer's permission (December 2026), with credit";
/** /all-routes lists only the first 100 routes; /routes-search/{q} matches q anywhere in a route name. */
export const PATHS = ['/all-routes', ...Array.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', (q) => `/routes-search/${q}`)];
export const PAUSE_MS = 1000;

interface PageRouteStop {
  order: number;
  location: { uuid: string; location_name: string; address: string | null; url_slug: string };
  default_bus_stop: { stop_description: string | null; is_two_way: boolean; coordinates: { latitude: number; longitude: number } | null } | null;
}
export interface PageRoute {
  uuid: string;
  route_name: string;
  has_local: boolean;
  has_govt: boolean;
  has_express: boolean;
  direction: string;
  route_stops: PageRouteStop[];
}

export interface MbusPlace {
  id: string;
  name: string;
  slug: string;
  address?: string;
  busStop?: { lat: number; lon: number; description?: string; twoWay: boolean };
}
export interface MbusRoute {
  id: string;
  name: string;
  /** The first page that listed it. */
  foundBy: string;
  local: boolean;
  govt: boolean;
  express: boolean;
  direction: string;
  placeIds: string[];
}
export interface MbusSnapshot {
  places: MbusPlace[];
  routes: MbusRoute[];
}

/** The routes in an Inertia page: JSON in the root element's HTML-escaped data-page attribute. */
export function pageRoutes(html: string): PageRoute[] {
  const attr = /\sdata-page="([^"]*)"/.exec(html)?.[1];
  const routes = attr && JSON.parse(decodeEntities(attr)).props?.routes;
  if (!Array.isArray(routes)) throw new Error('MangaluruBus page has no data-page routes');
  return routes;
}

const byName = (a: { name: string; id: string }, b: { name: string; id: string }) =>
  a.name.localeCompare(b.name, 'en', { numeric: true }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Each place once and each route once (by uuid), routes as ordered place ids, sorted so equal data writes equal bytes. */
export function compact(pages: { path: string; routes: PageRoute[] }[]): MbusSnapshot {
  const places = new Map<string, MbusPlace>();
  const routes = new Map<string, MbusRoute>();
  for (const { path: foundBy, routes: list } of pages)
    for (const r of list) {
      if (routes.has(r.uuid)) continue;
      const stops = [...r.route_stops].sort((a, b) => a.order - b.order);
      for (const { location: l, default_bus_stop: b } of stops) {
        if (places.has(l.uuid)) continue;
        const c = b?.coordinates;
        places.set(l.uuid, {
          id: l.uuid,
          name: l.location_name.trim(),
          slug: l.url_slug,
          ...(l.address?.trim() ? { address: l.address.trim() } : {}),
          ...(c ? { busStop: { lat: c.latitude, lon: c.longitude, ...(b.stop_description?.trim() ? { description: b.stop_description.trim() } : {}), twoWay: b.is_two_way } } : {}),
        });
      }
      routes.set(r.uuid, {
        id: r.uuid,
        name: r.route_name.trim(),
        foundBy,
        local: r.has_local,
        govt: r.has_govt,
        express: r.has_express,
        direction: r.direction,
        placeIds: stops.map((s) => s.location.uuid),
      });
    }
  return { places: Array.from(places.values()).sort(byName), routes: Array.from(routes.values()).sort(byName) };
}

/** Every page in PATHS, one request a second, retrying 429/5xx with a doubling pause; throws on repeated errors. */
export async function fetchPages(deps: FetchDeps = {}): Promise<{ path: string; routes: PageRoute[] }[]> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pages: { path: string; routes: PageRoute[] }[] = [];
  for (const [i, p] of PATHS.entries()) {
    if (i) await sleep(PAUSE_MS);
    const res = await fetchWithRetry(MBUS_URL + p, {}, { retries: 3, retryPauseMs: 5000, ...deps, sleep });
    pages.push({ path: p, routes: pageRoutes(await res.text()) });
  }
  return pages;
}

/** Fetch every page first; only then write the snapshot and its manifest entry. */
export async function run(dir: string = RAW_DIR, deps: FetchDeps = {}): Promise<MbusSnapshot> {
  const snapshot = compact(await fetchPages(deps));
  if (!snapshot.routes.length) throw new Error('MangaluruBus listed no routes; not saving');
  const content = JSON.stringify(snapshot, null, 1) + '\n';
  await mkdir(path.join(dir, path.dirname(MBUS_FILE)), { recursive: true });
  await writeFile(path.join(dir, MBUS_FILE), content);
  await updateManifest(dir, [{ name: MBUS_SOURCE, url: `${MBUS_URL}/`, licence: MBUS_LICENCE, fetched: utcDate(), sha256: sha256(content), file: MBUS_FILE }]);
  const fromSearch = snapshot.routes.filter((r) => r.foundBy !== PATHS[0]).length;
  const located = snapshot.places.filter((p) => p.busStop).length;
  console.log(
    `mangalurubus: ${snapshot.routes.length} routes (${snapshot.routes.length - fromSearch} from ${PATHS[0]}, ${fromSearch} only from /routes-search), ` +
      `${snapshot.places.length} places, ${located} with bus-stop coordinates`,
  );
  return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
