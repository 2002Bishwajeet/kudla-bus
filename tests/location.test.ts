import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastFix, nearby, routesAt, saveFix, watchLocation, NEARBY_RADIUS } from '../src/location';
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

  it('watches with high accuracy and reports fixes', () => {
    const onFix = vi.fn();
    watchLocation(onFix, vi.fn());
    expect(geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(geo.watchPosition.mock.calls[0][2]).toMatchObject({ enableHighAccuracy: true });
    geo.watchPosition.mock.calls[0][0]({ coords: { latitude: 12.9, longitude: 74.8 }, timestamp: 5 });
    expect(onFix).toHaveBeenCalledWith({ lat: 12.9, lon: 74.8, t: 5 });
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
