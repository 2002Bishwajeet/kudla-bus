// Move area- and landmark-located stops onto the real bus stop their routes pass (#76).
import { haversine, type LatLon } from '../../src/routing/geo';
import type { Route } from '../../src/types';
import { busStopFilter, type SlimElement } from '../fetch-raw';
import { jaroWinkler } from './jaro-winkler';
import { FUZZY_MIN, osmNames } from './match';

export const SNAP_RADIUS_M = 600;
/** Farthest a candidate without the stop's name may be from the line between the stop's neighbours on a route. */
export const CORRIDOR_M = 150;
/** Corridor distances within one step are a tie: a straight line between stops only roughly follows the road. */
export const CORRIDOR_STEP_M = 50;
/** Features this close are one physical stop: a pole and its platform, or the two sides of a road. */
export const SAME_PLACE_M = 50;

export interface SnapStop extends LatLon {
  id: string;
  /** Its names through the matcher's key(). */
  keys: string[];
  /** On a named bus stop, a bus station or an `exact` manual pin already: never moved, and its stop is taken. */
  exact: boolean;
}
export interface Snap {
  stopId: string;
  el: SlimElement & LatLon;
  metres: number;
  reason: 'name' | 'corridor';
  corridorM: number;
}

const M_PER_DEG = (6371008.8 * Math.PI) / 180;

/** Metres from p to the segment a–b, on a flat projection around p (fine over a few km). */
export function segmentDistance(p: LatLon, a: LatLon, b: LatLon): number {
  const xy = (q: LatLon) => [(q.lon - p.lon) * M_PER_DEG * Math.cos((p.lat * Math.PI) / 180), (q.lat - p.lat) * M_PER_DEG];
  const [[ax, ay], [bx, by]] = [xy(a), xy(b)];
  const [dx, dy] = [bx - ax, by - ay];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/**
 * The real stop each non-exact stop moves to: a feature with its name within SNAP_RADIUS_M, else the one nearest its
 * routes' corridor (then nearest the stop) if that is within CORRIDOR_M; a feature named after another stop is that
 * stop's. Two stops never share one physical stop: the one that moves less keeps it, the other stays put. No move takes
 * a stop more than maxHopM from a route neighbour.
 */
export function snapStops(stops: SnapStop[], routes: Pick<Route, 'stopIds'>[], elements: SlimElement[], key: (name: string) => string, maxHopM: number): Snap[] {
  const isBusOrPlatform = busStopFilter(elements);
  const features = elements
    .filter((el): el is SlimElement & LatLon => el.lat !== undefined && el.lon !== undefined && (el.tags.amenity === 'bus_station' || isBusOrPlatform(el)))
    .map((el) => ({ el, keys: osmNames(el.tags).map(key) }));
  const at = new Map<string, LatLon>(stops.map((s) => [s.id, s]));
  const segments = new Map<string, [LatLon, LatLon][]>();
  const neighbours = new Map<string, string[]>();
  for (const { stopIds } of routes)
    stopIds.forEach((id, i) => {
      const [prev, next] = [stopIds[i - 1], stopIds[i + 1]];
      segments.set(id, [...(segments.get(id) ?? []), [at.get(prev) ?? at.get(id)!, at.get(next) ?? at.get(id)!]]);
      neighbours.set(id, [...(neighbours.get(id) ?? []), ...[prev, next].filter((n) => n !== undefined)]);
    });
  const exact = stops.filter((s) => s.exact);
  const sameName = (s: SnapStop, keys: string[]) => keys.some((k) => s.keys.some((sk) => jaroWinkler(sk, k) >= FUZZY_MIN));
  const step = (m: number) => Math.floor(m / CORRIDOR_STEP_M);

  const best: Snap[] = [];
  for (const s of stops.filter((x) => !x.exact)) {
    const near = features
      .filter((f) => haversine(s, f.el) <= SNAP_RADIUS_M && !exact.some((x) => haversine(x, f.el) < SAME_PLACE_M))
      .map((f) => ({ ...f, metres: haversine(s, f.el), corridorM: Math.min(...segments.get(s.id)!.map(([a, b]) => segmentDistance(f.el, a, b))) }));
    const named = near.filter((f) => sameName(s, f.keys));
    const [top] = (named.length ? named : near.filter((f) => !stops.some((o) => sameName(o, f.keys)))).sort((a, b) => step(a.corridorM) - step(b.corridorM) || a.metres - b.metres || a.el.id - b.el.id);
    if (top && (named.length || top.corridorM <= CORRIDOR_M))
      best.push({ stopId: s.id, el: top.el, metres: top.metres, reason: named.length ? 'name' : 'corridor', corridorM: top.corridorM });
  }
  const kept: Snap[] = [];
  for (const snap of best.sort((a, b) => a.metres - b.metres || (a.stopId < b.stopId ? -1 : 1))) {
    const taken = kept.some((k) => haversine(k.el, snap.el) < SAME_PLACE_M);
    if (taken || neighbours.get(snap.stopId)!.some((n) => haversine(snap.el, at.get(n)!) > maxHopM)) continue;
    kept.push(snap);
    at.set(snap.stopId, snap.el);
  }
  return kept;
}
