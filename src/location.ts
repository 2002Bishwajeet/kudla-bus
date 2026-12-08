// Where the phone is, and which stops are near it (docs/SPEC.md → Location).
import { useEffect, useState } from 'preact/hooks';
import { stopsWithin, type LatLon } from './routing/geo';
import { read, write } from './storage';
import type { Network, Route, Stop } from './types';

export interface Fix extends LatLon {
  t: number;
}
export interface NearStop {
  stop: Stop;
  metres: number;
}

export const NEARBY_RADIUS = 1500;
const LAST_FIX = 'mb:v1:lastfix';

/** Up to `n` stops within `radius` walking metres, nearest first, plus the nearest stop at any distance. */
export function nearby(network: Network, point: LatLon, n = 3, radius = NEARBY_RADIUS): { stops: NearStop[]; nearest?: NearStop } {
  const all = stopsWithin(network, point, Infinity);
  return { stops: all.filter((s) => s.metres <= radius).slice(0, n), nearest: all[0] };
}

const byStop = new WeakMap<Network, Map<string, Route[]>>();

/** Routes that call at a stop, ordered by number ("2" before "10", "37" before "37A"). */
export function routesAt(network: Network, stopId: string): Route[] {
  let m = byStop.get(network);
  if (!m) {
    m = new Map();
    const sorted = network.routes.slice().sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }));
    for (const r of sorted) {
      for (const id of new Set(r.stopIds)) {
        const list = m.get(id);
        if (list) list.push(r);
        else m.set(id, [r]);
      }
    }
    byStop.set(network, m);
  }
  return m.get(stopId) ?? [];
}

export function lastFix(): Fix | undefined {
  const f = read<Partial<Fix> | null>(LAST_FIX, null);
  return f && typeof f.lat === 'number' && typeof f.lon === 'number' ? { lat: f.lat, lon: f.lon, t: Number(f.t) || 0 } : undefined;
}

export const saveFix = (f: Fix): void => write(LAST_FIX, f);

/**
 * Watches the position only while the page is visible: the watch is cleared on `visibilitychange`
 * to hidden and restarted on visible. Returns a stop function for unmount. A denial ends the watch.
 */
export function watchLocation(onFix: (f: Fix) => void, onError: (denied: boolean) => void): () => void {
  const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
  if (!geo) {
    onError(true);
    return () => {};
  }
  let id: number | null = null;
  let denied = false;
  const stop = () => {
    if (id !== null) geo.clearWatch(id);
    id = null;
  };
  const start = () => {
    if (id !== null || denied || document.visibilityState === 'hidden') return;
    id = geo.watchPosition(
      (p) => onFix({ lat: p.coords.latitude, lon: p.coords.longitude, t: p.timestamp }),
      (e) => {
        if (e.code === 1) {
          denied = true;
          stop();
        }
        onError(denied);
      },
      { enableHighAccuracy: true },
    );
  };
  const onVisibility = () => (document.visibilityState === 'hidden' ? stop() : start());
  document.addEventListener('visibilitychange', onVisibility);
  start();
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    stop();
  };
}

export interface LocationState {
  /** locating: waiting for a fresh fix (`fix` may be the last known one); off: denied or unavailable. */
  status: 'locating' | 'fresh' | 'off';
  fix?: Fix;
  refresh: () => void;
}

/** Live position for a mounted screen; the watch ends when the screen unmounts or the page hides. */
export function useLocation(): LocationState {
  const [run, setRun] = useState(0);
  const [state, setState] = useState<Omit<LocationState, 'refresh'>>(() => ({ status: 'locating', fix: lastFix() }));
  useEffect(() => {
    setState((s) => (s.status === 'locating' ? s : { ...s, status: 'locating' }));
    return watchLocation(
      (fix) => {
        saveFix(fix);
        setState({ status: 'fresh', fix });
      },
      // A brief loss of signal keeps a fresh fix on screen; a denial never does.
      (denied) => setState((s) => (denied || s.status !== 'fresh' ? { ...s, status: 'off' } : s)),
    );
  }, [run]);
  return { ...state, refresh: () => setRun((n) => n + 1) };
}
