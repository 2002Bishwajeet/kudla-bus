// docs/SPEC.md → Get-off alert
import type { NetworkData } from './data';
import { rideEnds } from './routing/boarding';
import { haversine, type LatLon } from './routing/geo';
import type { Leg, TripOption } from './routing/plan';
import { read, write } from './storage';
import type { Route, Stop } from './types';

export type Ride = Extract<Leg, { kind: 'ride' }>;
export type Phase = 'toBoard' | 'onBoard' | 'nearGetOff' | 'arrived';

export interface ActiveTrip {
  option: TripOption;
  leg: number;
  phase: Phase;
  boarded: number;
  passed: number;
}

type Stops = Map<string, LatLon & Pick<Stop, 'points'>>;
type Routes = Map<string, Route>;

export const ALERT_METRES = 300;
export const OFF_ROUTE_METRES = 500;
const AT_STOP_METRES = 150;
const CORRIDOR_METRES = 300;
const WORST_ACCURACY_METRES = 200;
const TRIP_KEY = 'mb:v1:trip';

export const rides = (option: TripOption): Ride[] => option.legs.filter((l): l is Ride => l.kind === 'ride');

const lonScale2 = (p: LatLon): number => Math.cos((p.lat * Math.PI) / 180) ** 2;

function metresToSegment(p: LatLon, a: LatLon, b: LatLon): number {
  const cos2 = lonScale2(p);
  const dLat = b.lat - a.lat;
  const dLon = b.lon - a.lon;
  const len = dLat ** 2 + cos2 * dLon ** 2;
  const t = len && Math.min(1, Math.max(0, ((p.lat - a.lat) * dLat + cos2 * (p.lon - a.lon) * dLon) / len));
  return haversine(p, { lat: a.lat + t * dLat, lon: a.lon + t * dLon });
}

function nearestSegmentAhead(trip: ActiveTrip, p: LatLon, stops: Stops): { metres: number; seg: number } {
  const ids = rides(trip.option)[trip.leg].stopIds;
  let metres = Infinity;
  let seg = 0;
  for (let k = Math.min(Math.max(trip.passed, 0), ids.length - 2); k < ids.length - 1; k++) {
    const d = metresToSegment(p, stops.get(ids[k])!, stops.get(ids[k + 1])!);
    if (d < metres) [metres, seg] = [d, k];
  }
  return { metres, seg };
}

export const fromRoute = (trip: ActiveTrip, p: LatLon, stops: Stops): number => nearestSegmentAhead(trip, p, stops).metres;

export const usable = (fix: { accuracy?: number }): boolean => (fix.accuracy ?? 0) <= WORST_ACCURACY_METRES;

function nearestStop(ids: string[], p: LatLon, stops: Stops, from: number, to: number): number {
  let best = -1;
  let metres = Infinity;
  for (let i = from; i <= to; i++) {
    const d = haversine(p, stops.get(ids[i])!);
    if (d <= AT_STOP_METRES && d < metres) [best, metres] = [i, d];
  }
  return best;
}

function pastNextStop(ids: string[], p: LatLon, stops: Stops): boolean {
  const at = (i: number) => stops.get(ids[i])!;
  return (
    haversine(p, at(0)) >= AT_STOP_METRES &&
    haversine(p, at(ids.length - 1)) > AT_STOP_METRES &&
    ids.slice(2).some((id, k) => metresToSegment(p, at(k + 1), stops.get(id)!) <= CORRIDOR_METRES)
  );
}

function pastExit(ids: string[], p: LatLon, stops: Stops): boolean {
  const [a, b] = [stops.get(ids[ids.length - 2])!, stops.get(ids[ids.length - 1])!];
  return (p.lat - b.lat) * (b.lat - a.lat) + lonScale2(p) * (p.lon - b.lon) * (b.lon - a.lon) >= 0;
}

/** The trip after one location fix; returns `trip` itself when nothing changed. `routes` place the get-off point by direction. */
export function advance(trip: ActiveTrip, fix: LatLon & { accuracy?: number }, stops: Stops, routes?: Routes): ActiveTrip {
  if (!usable(fix) || trip.phase === 'arrived') return trip;
  const all = rides(trip.option);
  if (trip.phase === 'toBoard') {
    const ids = all[trip.leg].stopIds;
    const boarded = nearestStop(ids, fix, stops, 0, ids.length - 2);
    if (boarded >= 0) return { ...trip, phase: 'onBoard', boarded, passed: boarded };
  }
  const leaving = trip.phase === 'nearGetOff' && pastExit(all[trip.leg].stopIds, fix, stops);
  const boarding = leaving ? trip.leg + 1 : trip.leg;
  if ((trip.phase === 'toBoard' || leaving) && boarding < all.length && pastNextStop(all[boarding].stopIds, fix, stops))
    return progress({ ...trip, leg: boarding, phase: 'onBoard', boarded: 0, passed: 0 }, fix, stops, routes);
  return trip.phase === 'toBoard' ? trip : progress(trip, fix, stops, routes);
}

function progress(trip: ActiveTrip, fix: LatLon & { accuracy?: number }, stops: Stops, routes?: Routes): ActiveTrip {
  const all = rides(trip.option);
  const ride = all[trip.leg];
  const ids = ride.stopIds;
  const last = ids.length - 1;
  const away = (i: number) => haversine(fix, stops.get(ids[i])!);
  const next = (phase: Phase, passed: number): ActiveTrip =>
    phase === trip.phase && passed === trip.passed ? trip : { ...trip, phase, passed };
  const waiting = trip.passed === trip.boarded && away(trip.boarded) <= AT_STOP_METRES + (fix.accuracy ?? 0);
  if (waiting) return trip;
  const { metres, seg } = nearestSegmentAhead(trip, fix, stops);
  let passed = Math.max(trip.passed, nearestStop(ids, fix, stops, trip.passed, seg + 1));
  if (metres <= CORRIDOR_METRES && away(seg + 1) < away(seg)) passed = Math.max(passed, seg);
  if (trip.phase === 'onBoard') {
    const exit = rideEnds(stops, ride, routes?.get(ride.routeId)).alight;
    const soon = haversine(fix, exit) <= ALERT_METRES || (last > 1 && away(last - 1) <= ALERT_METRES);
    return next(soon ? 'nearGetOff' : 'onBoard', passed);
  }
  if (passed < last) return next('nearGetOff', passed);
  return trip.leg < all.length - 1
    ? { ...trip, leg: trip.leg + 1, phase: 'toBoard', boarded: -1, passed: -1 }
    : next('arrived', passed);
}

export const passedStops = (trip: ActiveTrip): number =>
  rides(trip.option)
    .slice(0, trip.leg)
    .reduce((n, r) => n + r.stopIds.length, trip.passed + 1);

export const alertDue = (before: ActiveTrip, after: ActiveTrip): boolean =>
  after.phase === 'nearGetOff' && (before.phase !== 'nearGetOff' || before.leg !== after.leg);

let inMemory: ActiveTrip | undefined;
let ended: ActiveTrip | undefined;

const fits = (trip: ActiveTrip, data: NetworkData): boolean =>
  rides(trip.option).every((r) => data.routeById.has(r.routeId) && r.stopIds.every((id) => data.stopById.has(id)));

/** The active trip; one that uses a route or stop missing from `data` is ended. */
export function loadTrip(data?: NetworkData): ActiveTrip | undefined {
  const saved = read<ActiveTrip | null>(TRIP_KEY, null);
  const trip = inMemory || (typeof saved?.boarded === 'number' ? saved : undefined);
  if (!trip || !data || fits(trip, data)) return trip;
  clearTrip();
  return undefined;
}

export function saveTrip(trip: ActiveTrip): void {
  inMemory = trip;
  write(TRIP_KEY, trip);
}

function clearTrip(): void {
  inMemory = undefined;
  write(TRIP_KEY, null);
}

export function endTrip(): void {
  ended = loadTrip();
  clearTrip();
}

/** Brings back the last ended trip unless another one has started since; true when it did. */
export function resumeTrip(): boolean {
  if (!ended || loadTrip()) return false;
  saveTrip(ended);
  ended = undefined;
  return true;
}

export async function startTrip(option: TripOption): Promise<void> {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission();
  saveTrip({ option, leg: 0, phase: 'toBoard', boarded: -1, passed: -1 });
}

export function alertGetOff(title: string, body: string): void {
  navigator.vibrate?.([200, 100, 200]);
  // `renotify` is missing from TypeScript's NotificationOptions.
  const options = { body, tag: 'get-off', renotify: true } as NotificationOptions;
  navigator.serviceWorker?.ready.then((reg) => reg.showNotification(title, options)).catch(() => {});
}
