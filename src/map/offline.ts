import { read, write } from '../storage';
import { mapSupported } from './support';

/** The map route's cache in vite.config.ts: the service worker answers map requests, and their byte ranges, from it. */
const CACHE = 'kudla-bus-map';
const SAVED = 'mb:v1:offlineMap';

/** One entry of offline-map.json, which the build writes: the map chunk, its worker and everything in public/map. */
interface MapFile {
  path: string;
  bytes: number;
}

export type OfflineMap =
  | { state: 'none'; bytes: number }
  | { state: 'downloading'; done: number; total: number }
  | { state: 'ready'; bytes: number; date: number };

type Progress = (done: number, total: number) => void;

const url = (path: string) => new URL(path, new URL(import.meta.env.BASE_URL, location.href)).href;
const sum = (files: MapFile[]) => files.reduce((n, f) => n + f.bytes, 0);

let job: Promise<void> | undefined;
let progress = { done: 0, total: 0 };
const listeners = new Set<Progress>();

async function plan() {
  const files: MapFile[] = await (await fetch(url('offline-map.json'))).json();
  const cache = await caches.open(CACHE);
  const cached = await Promise.all(files.map((f) => cache.match(url(f.path))));
  return { cache, files, missing: files.filter((_, i) => !cached[i]) };
}

async function download(): Promise<void> {
  const { cache, files, missing } = await plan();
  if (!missing.length) return;
  progress = { done: 0, total: sum(missing) };
  for (const f of missing) {
    const res = await fetch(url(f.path));
    if (!res.ok || !res.body) throw new Error(`${res.status} ${f.path}`);
    const stored = cache.put(url(f.path), res.clone());
    const reader = res.body.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      progress.done += r.value.length;
      listeners.forEach((l) => l(progress.done, progress.total));
    }
    await stored;
  }
  const keep = new Set(files.map((f) => url(f.path)));
  for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
  write(SAVED, Date.now());
}

/** Starts the download, or joins the one already running. */
export function downloadOfflineMap(onProgress: Progress): Promise<void> {
  listeners.add(onProgress);
  job ??= download().finally(() => {
    job = undefined;
    listeners.clear();
  });
  return job;
}

export async function offlineMapStatus(): Promise<OfflineMap> {
  if (job) return { state: 'downloading', ...progress };
  const { files, missing } = await plan();
  return missing.length ? { state: 'none', bytes: sum(missing) } : { state: 'ready', bytes: sum(files), date: read(SAVED, 0) };
}

export async function removeOfflineMap(): Promise<void> {
  await caches.delete(CACHE);
  write(SAVED, 'removed');
}

/** docs/SPEC.md → Offline caching: on Wi-Fi the map follows the first visit on its own; otherwise it waits for the tap in Settings. */
export function autoDownloadOfflineMap(): void {
  const wifi = (navigator as { connection?: { type?: string } }).connection?.type === 'wifi';
  if (wifi && read(SAVED, null) !== 'removed' && mapSupported()) {
    navigator.serviceWorker?.ready.then(() => downloadOfflineMap(() => {})).catch(() => {});
  }
}
