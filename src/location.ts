import { useEffect, useRef, useState } from 'preact/hooks';
import { isIos } from './ios';
import { isUnconfirmed } from './route-labels';
import { stopsWithin, type LatLon } from './routing/geo';
import { read, write } from './storage';
import type { Network, Route, Stop } from './types';

export interface Fix extends LatLon {
  t: number;
  accuracy?: number;
  /** Degrees clockwise from north; only while moving. */
  heading?: number;
}
export interface NearStop {
  stop: Stop;
  metres: number;
}

export const NEARBY_RADIUS = 1500;
const LAST_FIX = 'mb:v1:lastfix';
const LOCATION_OK = 'mb:v1:locationOk';

export function nearby(network: Network, point: LatLon, n = 3, radius = NEARBY_RADIUS): { stops: NearStop[]; nearest?: NearStop } {
  const all = stopsWithin(network, point, Infinity);
  return { stops: all.filter((s) => s.metres <= radius).slice(0, n), nearest: all[0] };
}

const byStop = new WeakMap<Network, Map<string, Route[]>>();

export function routesAt(network: Network, stopId: string): Route[] {
  let m = byStop.get(network);
  if (!m) {
    m = new Map();
    const sorted = network.routes
      .slice()
      .sort((a, b) => Number(isUnconfirmed(a)) - Number(isUnconfirmed(b)) || a.number.localeCompare(b.number, 'en', { numeric: true }));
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
      ({ coords, timestamp }) =>
        onFix({
          lat: coords.latitude,
          lon: coords.longitude,
          t: timestamp,
          accuracy: coords.accuracy,
          ...(Number.isFinite(coords.heading) && { heading: coords.heading! }),
        }),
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
  status: 'idle' | 'locating' | 'fresh' | 'unavailable' | 'off';
  fix?: Fix;
}

let askNext = false;

/** For a tap that asks for location and then shows a new screen or panel: its session asks once on start. */
export const askOnNextScreen = (): void => {
  askNext = true;
};

export const initialLocation = (): LocationState => ({
  status: askNext || read(LOCATION_OK, false) ? 'locating' : 'idle',
  fix: lastFix(),
});

export const liveFix = ({ status, fix }: LocationState): Fix | undefined =>
  status === 'idle' || status === 'off' ? undefined : fix;

export function trackLocation(onState: (s: LocationState) => void): { request: () => void; stop: () => void } {
  let state = initialLocation();
  const ask = askNext;
  askNext = false;
  let live = true;
  let perm: PermissionStatus | undefined;
  let unwatch: (() => void) | undefined;
  const set = (next: Partial<LocationState>) => onState((state = { ...state, ...next }));

  const request = () => {
    unwatch?.();
    set({ status: 'locating' });
    unwatch = watchLocation(
      (fix) => {
        saveFix(fix);
        write(LOCATION_OK, true);
        set({ status: 'fresh', fix });
      },
      (denied) => {
        if (denied) {
          write(LOCATION_OK, false);
          set({ status: 'off' });
        } else if (state.status !== 'fresh') set({ status: 'unavailable' });
      },
    );
  };
  const onChange = () => {
    if (perm?.state === 'granted' && (state.status === 'idle' || state.status === 'off')) request();
  };
  // iOS Safari reports 'prompt' on every visit unless the site is set to Allow, and before 16 it has no
  // geolocation permission query at all, so a stored earlier grant stands in for 'granted'.
  const begin = (p?: PermissionState) => {
    if (!live) return;
    if (p === 'denied') write(LOCATION_OK, false);
    if (ask || p === 'granted' || (p !== 'denied' && read(LOCATION_OK, false))) request();
    else set({ status: p === 'denied' ? 'off' : 'idle' });
  };

  Promise.resolve()
    .then(() => navigator.permissions?.query({ name: 'geolocation' }))
    .then(
      (p) => {
        if (live && p) {
          perm = p;
          p.addEventListener('change', onChange);
        }
        begin(p?.state);
      },
      () => begin(),
    );

  return {
    request,
    stop: () => {
      live = false;
      perm?.removeEventListener('change', onChange);
      unwatch?.();
    },
  };
}

export type HelpPlatform = 'androidBrowser' | 'androidApp' | 'iphoneBrowser' | 'iphoneApp' | 'desktop';

export function locationHelp(userAgent: string, touchPoints: number, standalone: boolean): HelpPlatform {
  const os = /Android/i.test(userAgent) ? 'android' : isIos(userAgent, touchPoints) ? 'iphone' : undefined;
  return os ? `${os}${standalone ? 'App' : 'Browser'}` : 'desktop';
}

export function useLocation(): LocationState & { request: () => void } {
  const [state, setState] = useState(initialLocation);
  const session = useRef<ReturnType<typeof trackLocation> | null>(null);
  useEffect(() => {
    session.current = trackLocation(setState);
    return session.current.stop;
  }, []);
  return { ...state, request: () => session.current?.request() };
}
