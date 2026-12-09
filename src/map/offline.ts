import { read, write } from '../storage';
import { mapSupported } from './support';

export const MAP_CACHE = 'mangalore-bus-map';
const OLD_CACHE = 'kudla-bus-map';
const OLD_BASE = '/kudla-bus/';
const SAVED = 'mb:v1:offlineMap';

interface MapFile {
  path: string;
  bytes: number;
  rev: string;
}

export type OfflineMap =
  | { state: 'none'; bytes: number }
  | { state: 'downloading'; done: number; total: number }
  | { state: 'ready'; bytes: number; date?: number };

type Saved = number | 'removed';
type Watcher = (status: OfflineMap) => void;

const url = (path: string) => new URL(path, new URL(import.meta.env.BASE_URL, location.href)).href;
const key = (f: MapFile) => `${url(f.path)}?v=${f.rev}`;
const sum = (files: MapFile[]) => files.reduce((n, f) => n + f.bytes, 0);

function saved(): Saved | undefined {
  const v = read<unknown>(SAVED, null);
  return typeof v === 'number' || v === 'removed' ? v : undefined;
}
const save = (v: Saved) => write(SAVED, v);

let job: Promise<void> | undefined;
let progress = { done: 0, total: 0 };
const watchers = new Set<Watcher>();
const tell = (status: OfflineMap) => watchers.forEach((w) => w(status));
const refresh = () => offlineMapStatus().then(tell, () => {});

function rebase(href: string, base: string): string {
  const moved = new URL(href);
  if (moved.pathname.startsWith(OLD_BASE)) moved.pathname = base + moved.pathname.slice(OLD_BASE.length);
  return moved.href;
}

/** Moves a map saved under the old cache name or base path to the current ones (issue 207). */
export async function migrateMapCache(base = import.meta.env.BASE_URL): Promise<void> {
  const hadOld = await caches.has(OLD_CACHE);
  const cache = await caches.open(MAP_CACHE);
  for (const from of hadOld ? [await caches.open(OLD_CACHE), cache] : [cache]) {
    for (const req of await from.keys()) {
      const href = rebase(req.url, base);
      if (from === cache && href === req.url) continue;
      const res = await from.match(req, { ignoreVary: true });
      if (res) await cache.put(href, res);
      if (from === cache) await cache.delete(req);
    }
  }
  if (hadOld) await caches.delete(OLD_CACHE);
}

let migration: Promise<void> | undefined;
const migrated = () => (migration ??= migrateMapCache().catch(() => {}));

async function plan() {
  await migrated();
  const files: MapFile[] = await (await fetch(url('offline-map.json'))).json();
  const cache = await caches.open(MAP_CACHE);
  const cached = await Promise.all(files.map((f) => cache.match(key(f), { ignoreVary: true })));
  return { cache, files, missing: files.filter((_, i) => !cached[i]) };
}

async function dropOtherRevisions(cache: Cache, files: MapFile[]) {
  const keep = new Set(files.map(key));
  for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
}

async function download(): Promise<void> {
  const { cache, files, missing } = await plan();
  await dropOtherRevisions(cache, files);
  if (!missing.length) return;
  progress = { done: 0, total: sum(missing) };
  for (const f of missing) {
    const res = await fetch(key(f));
    if (!res.ok || !res.body) throw new Error(`${res.status} ${f.path}`);
    const stored = cache.put(key(f), res.clone());
    const reader = res.body.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      progress.done += r.value.length;
      tell({ state: 'downloading', ...progress });
    }
    await stored;
  }
  save(Date.now());
}

/** Calls `onStatus` with the status now and after every change, until the returned unsubscribe runs. */
export function watchOfflineMap(onStatus: Watcher): () => void {
  watchers.add(onStatus);
  offlineMapStatus().then((s) => watchers.has(onStatus) && onStatus(s), () => {});
  return () => void watchers.delete(onStatus);
}

/** Starts the download, or joins the one already running. */
export function downloadOfflineMap(): Promise<void> {
  job ??= download().finally(() => {
    job = undefined;
    void refresh();
  });
  return job;
}

export async function offlineMapStatus(): Promise<OfflineMap> {
  if (job) return { state: 'downloading', ...progress };
  const { files, missing } = await plan();
  if (missing.length) return { state: 'none', bytes: sum(missing) };
  const date = saved();
  return { state: 'ready', bytes: sum(files), date: typeof date === 'number' ? date : undefined };
}

export const mapReachable = (): boolean => navigator.onLine || typeof saved() === 'number';

export async function removeOfflineMap(): Promise<void> {
  await migrated();
  await caches.delete(MAP_CACHE);
  save('removed');
  await refresh();
}

/** docs/SPEC.md → Offline caching: on Wi-Fi the map follows the first visit on its own; otherwise it waits for the tap in Settings. */
export function autoDownloadOfflineMap(): void {
  const wifi = (navigator as { connection?: { type?: string } }).connection?.type === 'wifi';
  if (wifi && saved() !== 'removed' && mapSupported()) {
    navigator.serviceWorker?.ready.then(downloadOfflineMap).catch(() => {});
  }
}
