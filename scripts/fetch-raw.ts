// Snapshot every external data source once into data/raw/ so build-data.ts reads files only.
// Run: npm run data:fetch   (see docs/SPEC.md -> "Data pipeline")
//
// Deliberately NOT fetched: kempubus.in (unclear terms), mangaloretaxi.com (no scraping). KSRTC's timetable: scripts/fetch-ksrtc.ts, once permitted.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { haversine, type LatLon } from '../src/routing/geo';

export const USER_AGENT = 'kudla-bus-data/0.1 (+https://github.com/2002Bishwajeet/kudla-bus)';

export const RAW_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'raw');

export const FILES = {
  wikipedia: 'wikipedia-mangaluru-city-bus-routes.html',
  csv: 'mangalore-bus-routes.csv',
  overpass: 'overpass.json',
  places: 'overpass-places.json',
  manifest: 'manifest.json',
} as const;

export type Bbox = { south: number; west: number; north: number; east: number };

/** Talapady (Kerala border) to Mulki and Kateel, coast to Moodbidri, BC Road and Konaje (#51). */
export const BBOX: Bbox = { south: 12.7, west: 74.78, north: 13.15, east: 75.1 };

export const WIKIPEDIA_PAGE = 'Mangaluru City Bus routes';
export const WIKIPEDIA_PAGE_URL = 'https://en.wikipedia.org/wiki/Mangalore_City_Bus_routes';
export const WIKIPEDIA_API_URL =
  'https://en.wikipedia.org/w/api.php?action=parse&prop=text%7Crevid&format=json&formatversion=2&redirects=1&page=' +
  encodeURIComponent(WIKIPEDIA_PAGE.replace(/ /g, '_'));

const CSV_REPO = 'https://raw.githubusercontent.com/mrkushalsm/Mangalore-Bus-Routes';
/** `main` first, `master` if it 404s. */
export const CSV_URLS = ['main', 'master'].map((b) => `${CSV_REPO}/${b}/public/data/bus-data.csv`);

/** overpass-api.de bans some IPs, so local runs use a mirror; the monthly CI run sets the main server (#203). */
export const OVERPASS_URL = process.env.OVERPASS_URL ?? 'https://overpass.openstreetmap.fr/api/interpreter';

export const LANDMARK_AMENITIES = [
  'hospital',
  'college',
  'university',
  'school',
  'place_of_worship',
  'marketplace',
  'cinema',
  'townhall',
  'police',
];

/** Tags kept from every OSM element: names first, then the kind tags that say what it is. */
export const KEPT_TAGS = [
  'name',
  'name:en',
  'name:kn',
  'name:hi',
  'alt_name',
  'old_name',
  'highway',
  'public_transport',
  'amenity',
  'bus',
  'train',
  'tram',
  'ferry',
  'place',
  'tourism',
  'shop',
  'railway',
  'aeroway',
  'leisure',
  'historic',
  'junction',
];

/** Every named feature with one of these keys is a searchable place (#203); a named building only when nothing else says what it is. */
export const PLACE_KEYS = ['amenity', 'shop', 'office', 'healthcare', 'craft', 'tourism', 'leisure', 'club', 'building'];
export const PLACE_TAGS = ['name', 'name:en', 'name:kn', 'name:hi', ...PLACE_KEYS];
export const PLACES_SOURCE = 'OpenStreetMap places via Overpass API';
export const MIN_PLACES = 1000;

export const LICENCES = {
  wikipedia: 'CC BY-SA 4.0',
  csv: 'MIT',
  overpass: 'ODbL 1.0',
} as const;

/** Overpass takes the bbox as (south, west, north, east). */
const bboxFilter = (b: Bbox) => `(${b.south},${b.west},${b.north},${b.east})`;
const overpassQuery = (lines: string[]) => `[out:json][timeout:180];\n(\n${lines.map((l) => `  ${l}`).join('\n')}\n);\nout center;`;

export function buildOverpassQuery(b: Bbox = BBOX): string {
  const box = bboxFilter(b);
  const lines = [
    `nwr["highway"="bus_stop"]${box};`,
    `nwr["public_transport"~"^(platform|station)$"]${box};`,
    `nwr["amenity"="bus_station"]${box};`,
    `node["place"]["name"]${box};`,
    `nwr["amenity"~"^(${LANDMARK_AMENITIES.join('|')})$"]["name"]${box};`,
    `nwr["tourism"]["name"]${box};`,
    `nwr["shop"="mall"]["name"]${box};`,
    `nwr["railway"="station"]["name"]${box};`,
    `nwr["aeroway"="aerodrome"]["name"]${box};`,
    `nwr["leisure"~"^(park|stadium)$"]["name"]${box};`,
    `nwr["historic"]["name"]${box};`,
    `nwr["junction"]["name"]${box};`,
  ];
  return overpassQuery(lines);
}

export const buildPlacesQuery = (b: Bbox = BBOX): string => overpassQuery(PLACE_KEYS.map((k) => `nwr["${k}"]["name"]${bboxFilter(b)};`));

type RawElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

export type SlimElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  tags: Record<string, string>;
};

const TYPE_ORDER: Record<string, number> = { node: 0, way: 1, relation: 2 };

/** Keep only the tags we use and one position per element (ways/relations use their centre); stable order. */
export function slimOverpassElements(elements: RawElement[], kept: string[] = KEPT_TAGS): SlimElement[] {
  return elements
    .map((e): SlimElement => {
      const tags: Record<string, string> = {};
      for (const k of kept) if (e.tags && e.tags[k] !== undefined) tags[k] = e.tags[k];
      const lat = e.lat ?? e.center?.lat;
      const lon = e.lon ?? e.center?.lon;
      return { type: e.type, id: e.id, ...(lat !== undefined && lon !== undefined ? { lat, lon } : {}), tags };
    })
    .sort((a, b) => (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) || a.id - b.id);
}

export const PRETTY_LIMIT_BYTES = 3 * 1024 * 1024;

/** Pretty-printed only while it stays under ~3 MB; minified otherwise. */
export function serializeOverpass(data: unknown): string {
  const pretty = JSON.stringify(data, null, 2);
  return Buffer.byteLength(pretty) <= PRETTY_LIMIT_BYTES ? pretty + '\n' : JSON.stringify(data) + '\n';
}

export function utcDate(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}

export type FetchDeps = {
  fetchImpl?: (url: string, init: any) => Promise<Response>;
  sleep?: (ms: number) => Promise<void>;
  retryPauseMs?: number;
  retries?: number;
};

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One request; retry on 429/5xx (once by default), doubling the pause each time; otherwise throw. */
export async function fetchWithRetry(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}, deps: FetchDeps = {}): Promise<Response> {
  const doFetch = deps.fetchImpl ?? ((u: string, i: any) => fetch(u, i));
  const sleep = deps.sleep ?? wait;
  const full = { ...init, headers: { 'User-Agent': USER_AGENT, ...init.headers } };
  for (let attempt = 0; ; attempt++) {
    const res = await doFetch(url, full);
    if (res.ok) return res;
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= (deps.retries ?? 1)) throw new HttpError(res.status, url);
    await sleep((deps.retryPauseMs ?? 30_000) * 2 ** attempt);
  }
}

export type ManifestEntry = {
  name: string;
  url: string;
  licence: string;
  fetched: string;
  sha256: string;
  revid?: number;
  /** Path under data/raw/ when it is not one of FILES. */
  file?: string;
};

/** Replace the manifest entries with these names and keep every other source, such as the cited KSRTC articles. */
export async function updateManifest(dir: string, entries: ManifestEntry[]): Promise<void> {
  const file = path.join(dir, FILES.manifest);
  const old: ManifestEntry[] = await readFile(file, 'utf8').then((text) => JSON.parse(text).sources, () => []);
  const fresh = new Map(entries.map((e) => [e.name, e]));
  const sources = [...old.map((s) => fresh.get(s.name) ?? s), ...entries.filter((e) => !old.some((s) => s.name === e.name))];
  await writeFile(file, JSON.stringify({ sources }, null, 2) + '\n');
}

/** One fetched, validated source, held in memory until every source has succeeded. */
export type Snapshot = { file: string; content: string; entry: ManifestEntry };

export const NON_BUS_MODE_TAGS = ['train', 'tram', 'ferry', 'railway'] as const;
export const RAILWAY_STATION_RADIUS_M = 100;

export function isBusStop(el: Pick<SlimElement, 'lat' | 'lon' | 'tags'>, railwayStations: LatLon[]): boolean {
  const t = el.tags;
  if (t.highway === 'bus_stop') return true;
  if (t.public_transport !== 'platform') return false;
  if (t.bus === 'yes') return true;
  if (NON_BUS_MODE_TAGS.some((k) => t[k] !== undefined && t[k] !== 'no')) return false;
  if (el.lat === undefined || el.lon === undefined) return true;
  const at = { lat: el.lat, lon: el.lon };
  return !railwayStations.some((s) => haversine(at, s) <= RAILWAY_STATION_RADIUS_M);
}

export function busStopFilter(elements: SlimElement[]): (el: SlimElement) => boolean {
  const stations = elements.filter((e): e is SlimElement & LatLon => e.tags.railway === 'station' && e.lat !== undefined && e.lon !== undefined);
  return (el) => isBusStop(el, stations);
}

export const MIN_BUS_STOPS = 50;

/** Validate an Overpass reply and build the snapshot payload. Throws on runtime errors and thin results. */
export function parseOverpassResponse(json: {
  osm3s?: { timestamp_osm_base?: string };
  remark?: string;
  elements?: RawElement[];
}): { elements: SlimElement[]; busStops: number; payload: { osm_base?: string; bbox: Bbox; elements: SlimElement[] } } {
  // A timeout or out-of-memory comes back as HTTP 200 with a `remark` and a truncated element list.
  if (json.remark) throw new Error(`Overpass reported a runtime error: ${json.remark}`);
  const elements = slimOverpassElements(json.elements ?? []);
  const busStops = elements.filter(busStopFilter(elements)).length;
  if (busStops < MIN_BUS_STOPS) throw new Error(`Overpass returned only ${busStops} bus stops in the bbox (expected > 100); not saving`);
  return { elements, busStops, payload: { osm_base: json.osm3s?.timestamp_osm_base, bbox: BBOX, elements } };
}

type OverpassReply = Parameters<typeof parseOverpassResponse>[0];

/** Validate the places reply: throws on runtime errors and thin results. */
export function parsePlacesResponse(json: OverpassReply): { osm_base?: string; bbox: Bbox; elements: SlimElement[] } {
  if (json.remark) throw new Error(`Overpass reported a runtime error: ${json.remark}`);
  const elements = slimOverpassElements(json.elements ?? [], PLACE_TAGS);
  if (elements.length < MIN_PLACES) throw new Error(`Overpass returned only ${elements.length} named places in the bbox (expected > ${MIN_PLACES}); not saving`);
  return { osm_base: json.osm3s?.timestamp_osm_base, bbox: BBOX, elements };
}

const postOverpass = async (query: string): Promise<OverpassReply> =>
  (await fetchWithRetry(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
  }).then((r) => r.json())) as OverpassReply;

async function fetchWikipedia(fetched: string): Promise<Snapshot> {
  const res = await fetchWithRetry(WIKIPEDIA_API_URL);
  const json = (await res.json()) as { error?: { info?: string }; parse?: { title: string; revid: number; text: string } };
  if (!json.parse) throw new Error(`Wikipedia page "${WIKIPEDIA_PAGE}" not found: ${json.error?.info ?? 'no parse result'}`);
  const html = json.parse.text;
  if (!/<table[\s>]/i.test(html)) throw new Error(`Wikipedia page "${json.parse.title}" has no <table> (route table missing)`);
  console.log(`wikipedia: ${json.parse.title} rev ${json.parse.revid}, ${html.length} chars`);
  return {
    file: FILES.wikipedia,
    content: html,
    entry: { name: 'Wikipedia: Mangaluru City Bus routes', url: WIKIPEDIA_PAGE_URL, licence: LICENCES.wikipedia, fetched, sha256: sha256(html), revid: json.parse.revid },
  };
}

async function fetchCsv(fetched: string): Promise<Snapshot> {
  for (const url of CSV_URLS) {
    let res: Response;
    try {
      res = await fetchWithRetry(url);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) continue;
      throw e;
    }
    const csv = await res.text();
    const rows = csv.split(/\r?\n/).filter((l) => l.trim()).length - 1;
    console.log(`csv: ${rows} rows from ${url}`);
    return {
      file: FILES.csv,
      content: csv,
      entry: { name: 'mrkushalsm/Mangalore-Bus-Routes bus-data.csv', url, licence: LICENCES.csv, fetched, sha256: sha256(csv) },
    };
  }
  throw new Error(`CSV not found at any of: ${CSV_URLS.join(', ')}`);
}

async function fetchOverpass(fetched: string): Promise<Snapshot> {
  const { elements, busStops, payload } = parseOverpassResponse(await postOverpass(buildOverpassQuery()));
  const content = serializeOverpass(payload);
  console.log(`overpass: ${elements.length} elements, ${busStops} bus stops`);
  return {
    file: FILES.overpass,
    content,
    entry: { name: 'OpenStreetMap via Overpass API', url: OVERPASS_URL, licence: LICENCES.overpass, fetched, sha256: sha256(content) },
  };
}

export async function fetchPlaces(fetched: string): Promise<Snapshot> {
  const payload = parsePlacesResponse(await postOverpass(buildPlacesQuery()));
  const content = JSON.stringify(payload) + '\n';
  console.log(`overpass places: ${payload.elements.length} named features`);
  return {
    file: FILES.places,
    content,
    entry: { name: PLACES_SOURCE, url: OVERPASS_URL, licence: LICENCES.overpass, fetched, sha256: sha256(content) },
  };
}

/** Fetch and validate every source first; only then write the snapshots and update the manifest together. */
export async function run(dir: string = RAW_DIR): Promise<void> {
  const fetched = utcDate();
  // One request at a time, in order.
  const snapshots = [await fetchWikipedia(fetched), await fetchCsv(fetched), await fetchOverpass(fetched), await fetchPlaces(fetched)];
  await mkdir(dir, { recursive: true });
  for (const s of snapshots) await writeFile(path.join(dir, s.file), s.content);
  await updateManifest(dir, snapshots.map((s) => s.entry));
  console.log(`wrote ${snapshots.length} snapshots and ${FILES.manifest} to ${dir}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
