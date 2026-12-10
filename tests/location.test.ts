import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askOnNextScreen,
  initialLocation,
  lastFix,
  liveFix,
  locationHelp,
  nearby,
  routesAt,
  saveFix,
  trackLocation,
  watchLocation,
  NEARBY_RADIUS,
  type LocationState,
} from '../src/location';
import { toyNetwork } from './fixtures/toy-network';

const at = (id: string) => {
  const s = toyNetwork.stops.find((x) => x.id === id)!;
  return { lat: s.lat, lon: s.lon };
};

describe('nearby', () => {
  it('returns the 3 nearest stops within the radius, nearest first', () => {
    // Just west of c: b, e and d are all within 1.5 km walking; d is 4th and left out.
    const { stops, nearest } = nearby(toyNetwork, { lat: at('c').lat, lon: at('c').lon - 0.0005 });
    expect(stops.map((s) => s.stop.id)).toEqual(['c', 'b', 'e']);
    expect(stops.every((s) => s.metres <= NEARBY_RADIUS)).toBe(true);
    expect(stops.map((s) => s.metres)).toEqual([...stops.map((s) => s.metres)].sort((a, b) => a - b));
    expect(nearest?.stop.id).toBe('c');
  });

  it('drops stops beyond the radius even when fewer than 3 remain', () => {
    const { stops } = nearby(toyNetwork, at('l'));
    expect(stops.map((s) => s.stop.id)).toEqual(['l', 'k']);
  });

  it('reports the nearest stop when none is within the radius', () => {
    const far = { lat: at('m').lat - 0.03, lon: at('m').lon };
    const { stops, nearest } = nearby(toyNetwork, far);
    expect(stops).toEqual([]);
    expect(nearest?.stop.id).toBe('m');
    expect(nearest!.metres).toBeGreaterThan(NEARBY_RADIUS);
  });

  it('handles a network without stops', () => {
    expect(nearby({ ...toyNetwork, stops: [] }, at('a'))).toEqual({ stops: [], nearest: undefined });
  });
});

describe('routesAt', () => {
  it('lists every route through a stop once, by number', () => {
    expect(routesAt(toyNetwork, 'c').map((r) => r.number)).toEqual(['1', '2']);
    expect(routesAt(toyNetwork, 'm')).toEqual([]);
  });

  it('puts routes only old lists give after the confirmed ones (#305)', () => {
    const routes = toyNetwork.routes.map((r) => (r.id === 'r1' ? { ...r, numberConfidence: 'old' as const } : r));
    expect(routesAt({ ...toyNetwork, routes }, 'a').map((r) => r.number)).toEqual(['5', '1']);
  });
});

describe('last fix', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('round-trips through mb:v1:lastfix', () => {
    expect(lastFix()).toBeUndefined();
    saveFix({ lat: 12.86, lon: 74.84, t: 1 });
    expect(localStorage.getItem('mb:v1:lastfix')).toBeTruthy();
    expect(lastFix()).toEqual({ lat: 12.86, lon: 74.84, t: 1 });
  });

  it('ignores a malformed value', () => {
    localStorage.setItem('mb:v1:lastfix', '{"lat":"x"}');
    expect(lastFix()).toBeUndefined();
  });
});

describe('watchLocation', () => {
  let doc: EventTarget & { visibilityState: string };
  let geo: { watchPosition: ReturnType<typeof vi.fn>; clearWatch: ReturnType<typeof vi.fn> };
  let next = 0;

  const hide = (state: 'hidden' | 'visible') => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    geo = { watchPosition: vi.fn(() => ++next), clearWatch: vi.fn() };
    vi.stubGlobal('document', doc);
    vi.stubGlobal('navigator', { geolocation: geo });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('watches with high accuracy and reports fixes with their accuracy', () => {
    const onFix = vi.fn();
    watchLocation(onFix, vi.fn());
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(geo.watchPosition.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: true });
    geo.watchPosition.mock.calls[0][0]({ coords: { latitude: 12.9, longitude: 74.8, accuracy: 25 }, timestamp: 5 });
    expect(onFix).toHaveBeenCalledWith({ lat: 12.9, lon: 74.8, t: 5, accuracy: 25 });
  });

  it('reports the heading when the browser gives one, and none while standing still', () => {
    const onFix = vi.fn();
    watchLocation(onFix, vi.fn());
    const send = geo.watchPosition.mock.calls[0][0];
    send({ coords: { latitude: 12.9, longitude: 74.8, accuracy: 10, heading: 90 }, timestamp: 5 });
    expect(onFix).toHaveBeenLastCalledWith({ lat: 12.9, lon: 74.8, t: 5, accuracy: 10, heading: 90 });
    send({ coords: { latitude: 12.9, longitude: 74.8, accuracy: 10, heading: NaN }, timestamp: 6 });
    send({ coords: { latitude: 12.9, longitude: 74.8, accuracy: 10, heading: null }, timestamp: 7 });
    expect(onFix.mock.calls.slice(1).map(([f]) => f.heading)).toEqual([undefined, undefined]);
  });

  it('stops watching while the page is hidden and resumes when visible', () => {
    watchLocation(vi.fn(), vi.fn());
    const id = geo.watchPosition.mock.results[0].value;
    hide('hidden');
    expect(geo.clearWatch).toHaveBeenCalledWith(id);
    hide('hidden');
    expect(geo.clearWatch).toHaveBeenCalledTimes(1);
    hide('visible');
    expect(geo.watchPosition).toHaveBeenCalledTimes(2);
  });

  it('does not start while hidden', () => {
    doc.visibilityState = 'hidden';
    watchLocation(vi.fn(), vi.fn());
    expect(geo.watchPosition).not.toHaveBeenCalled();
    hide('visible');
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
  });

  it('clears the watch and the listener on stop (unmount)', () => {
    const stop = watchLocation(vi.fn(), vi.fn());
    const id = geo.watchPosition.mock.results[0].value;
    stop();
    expect(geo.clearWatch).toHaveBeenCalledWith(id);
    hide('visible');
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
  });

  it('reports denial and stops watching', () => {
    const onError = vi.fn();
    watchLocation(vi.fn(), onError);
    geo.watchPosition.mock.calls[0][1]({ code: 1 });
    expect(onError).toHaveBeenCalledWith(true);
    expect(geo.clearWatch).toHaveBeenCalledTimes(1);
    hide('hidden');
    hide('visible');
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
  });

  it('reports an unavailable position but keeps watching', () => {
    const onError = vi.fn();
    watchLocation(vi.fn(), onError);
    geo.watchPosition.mock.calls[0][1]({ code: 2 });
    expect(onError).toHaveBeenCalledWith(false);
    expect(geo.clearWatch).not.toHaveBeenCalled();
  });

  it('reports an error when geolocation is missing', () => {
    vi.stubGlobal('navigator', {});
    const onError = vi.fn();
    expect(() => watchLocation(vi.fn(), onError)()).not.toThrow();
    expect(onError).toHaveBeenCalledWith(true);
  });
});

describe('trackLocation', () => {
  let geo: { watchPosition: ReturnType<typeof vi.fn>; clearWatch: ReturnType<typeof vi.fn> };
  let store: Map<string, string>;
  let perm: (EventTarget & { state: PermissionState }) | undefined;
  let states: LocationState[];

  const settle = () => new Promise((r) => setTimeout(r));
  const status = () => states.at(-1)?.status;
  const stubPermissions = (query: () => Promise<unknown>) => vi.stubGlobal('navigator', { geolocation: geo, permissions: { query } });
  const permission = (state: PermissionState) => {
    perm = Object.assign(new EventTarget(), { state });
    stubPermissions(() => Promise.resolve(perm));
  };
  const track = () => trackLocation((s) => states.push(s));

  beforeEach(() => {
    store = new Map();
    states = [];
    perm = undefined;
    geo = { watchPosition: vi.fn(() => 1), clearWatch: vi.fn() };
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal('navigator', { geolocation: geo });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts idle, or locating when location was allowed before', () => {
    expect(initialLocation().status).toBe('idle');
    store.set('mb:v1:locationOk', 'true');
    expect(initialLocation().status).toBe('locating');
  });

  it('watches silently when permission is already granted', async () => {
    permission('granted');
    track();
    await settle();
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(status()).toBe('locating');
    geo.watchPosition.mock.calls[0][0]({ coords: { latitude: 12.9, longitude: 74.8 }, timestamp: 5 });
    expect(states.at(-1)).toMatchObject({ status: 'fresh', fix: { lat: 12.9, lon: 74.8 } });
    expect(store.get('mb:v1:locationOk')).toBe('true');
  });

  it('stays idle on prompt until request() is called', async () => {
    permission('prompt');
    const session = track();
    await settle();
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(status()).toBe('idle');
    session.request();
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(status()).toBe('locating');
  });

  it('on prompt, watches straight away after an earlier grant, and never shows the card meanwhile (iOS Safari, #102)', async () => {
    store.set('mb:v1:locationOk', 'true');
    permission('prompt');
    expect(initialLocation().status).toBe('locating');
    track();
    await settle();
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(states.map((s) => s.status)).toEqual(['locating']);
  });

  it('after an earlier grant, also watches when the permission query fails', async () => {
    store.set('mb:v1:locationOk', 'true');
    stubPermissions(() => Promise.reject(new TypeError('geolocation')));
    track();
    await settle();
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
  });

  it('is off when denied despite an earlier grant, and forgets the grant', async () => {
    store.set('mb:v1:locationOk', 'true');
    permission('denied');
    track();
    await settle();
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(status()).toBe('off');
    expect(store.get('mb:v1:locationOk')).toBe('false');
  });

  it('is off when denied, without watching', async () => {
    permission('denied');
    track();
    await settle();
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(status()).toBe('off');
  });

  it('stays idle without the Permissions API', async () => {
    track();
    await settle();
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(status()).toBe('idle');
  });

  it('stays idle when the permission query fails', async () => {
    stubPermissions(() => Promise.reject(new TypeError('geolocation')));
    track();
    await settle();
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(status()).toBe('idle');
  });

  it('without the Permissions API, watches silently after an earlier grant', async () => {
    store.set('mb:v1:locationOk', 'true');
    track();
    await settle();
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
  });

  it('forgets the grant when location is denied', async () => {
    store.set('mb:v1:locationOk', 'true');
    track();
    await settle();
    geo.watchPosition.mock.calls[0][1]({ code: 1 });
    expect(status()).toBe('off');
    expect(store.get('mb:v1:locationOk')).toBe('false');
  });

  it('is not off when the position is unavailable with permission granted', async () => {
    permission('granted');
    track();
    await settle();
    geo.watchPosition.mock.calls[0][1]({ code: 2 });
    expect(status()).toBe('unavailable');
    expect(store.get('mb:v1:locationOk')).toBeUndefined();
    geo.watchPosition.mock.calls[0][0]({ coords: { latitude: 12.9, longitude: 74.8 }, timestamp: 5 });
    expect(status()).toBe('fresh');
  });

  it('keeps a fresh fix through an unavailable position', async () => {
    permission('granted');
    track();
    await settle();
    geo.watchPosition.mock.calls[0][0]({ coords: { latitude: 12.9, longitude: 74.8 }, timestamp: 5 });
    geo.watchPosition.mock.calls[0][1]({ code: 2 });
    expect(status()).toBe('fresh');
  });

  it('keeps the last fix when Locate me cannot get a new one', async () => {
    permission('granted');
    const session = track();
    await settle();
    geo.watchPosition.mock.calls[0][0]({ coords: { latitude: 12.9, longitude: 74.8 }, timestamp: 5 });
    session.request();
    geo.watchPosition.mock.calls[1][1]({ code: 2 });
    expect(status()).toBe('unavailable');
    expect(liveFix(states.at(-1)!)).toMatchObject({ lat: 12.9, lon: 74.8 });
  });

  it('starts watching when permission is granted elsewhere', async () => {
    permission('prompt');
    track();
    await settle();
    perm!.state = 'granted';
    perm!.dispatchEvent(new Event('change'));
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
  });

  it('does nothing once stopped before the permission is known', async () => {
    permission('granted');
    track().stop();
    await settle();
    expect(geo.watchPosition).not.toHaveBeenCalled();
  });

  it('stops watching on stop()', async () => {
    permission('granted');
    const session = track();
    await settle();
    session.stop();
    expect(geo.clearWatch).toHaveBeenCalledWith(1);
  });

  it('asks once on the next screen after askOnNextScreen()', async () => {
    permission('prompt');
    askOnNextScreen();
    expect(initialLocation().status).toBe('locating');
    track();
    await settle();
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(initialLocation().status).toBe('idle');
    track();
    await settle();
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
  });

  it('is off again when asked after a denial', async () => {
    permission('denied');
    askOnNextScreen();
    track();
    await settle();
    geo.watchPosition.mock.calls[0][1]({ code: 1 });
    expect(status()).toBe('off');
  });

  it('stops listening for a grant on stop()', async () => {
    permission('prompt');
    const session = track();
    await settle();
    session.stop();
    perm!.state = 'granted';
    perm!.dispatchEvent(new Event('change'));
    expect(geo.watchPosition).not.toHaveBeenCalled();
  });
});

describe('liveFix', () => {
  const fix = { lat: 1, lon: 2, t: 3 };
  it('uses a fix only once location is allowed', () => {
    expect(liveFix({ status: 'idle', fix })).toBeUndefined();
    expect(liveFix({ status: 'off', fix })).toBeUndefined();
    expect(liveFix({ status: 'locating', fix })).toBe(fix);
    expect(liveFix({ status: 'fresh', fix })).toBe(fix);
    expect(liveFix({ status: 'unavailable', fix })).toBe(fix);
  });
});

describe('locationHelp', () => {
  const ANDROID = 'Mozilla/5.0 (Linux; Android 13; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
  const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

  it('gives the steps for the browser or the installed app', () => {
    expect(locationHelp(ANDROID, 5, false)).toBe('androidBrowser');
    expect(locationHelp(ANDROID, 5, true)).toBe('androidApp');
    expect(locationHelp(IPHONE, 5, false)).toBe('iphoneBrowser');
    expect(locationHelp(IPHONE, 5, true)).toBe('iphoneApp');
  });

  it('gives iPhone steps on an iPad, which reports a Mac', () => {
    expect(locationHelp(IPAD, 5, false)).toBe('iphoneBrowser');
    expect(locationHelp(IPAD, 5, true)).toBe('iphoneApp');
  });

  it('falls back to desktop steps', () => {
    expect(locationHelp(DESKTOP, 0, false)).toBe('desktop');
    expect(locationHelp(DESKTOP, 0, true)).toBe('desktop');
    expect(locationHelp(IPAD, 0, false)).toBe('desktop');
  });
});
