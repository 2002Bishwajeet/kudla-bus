// Trip in progress and the get-off alert (docs/SPEC.md → Get-off alert): all on the phone, no server.
import { haversine, type LatLon } from './routing/geo';
import type { Leg, TripOption } from './routing/plan';
import { read, write } from './storage';

export type Ride = Extract<Leg, { kind: 'ride' }>;

export interface ActiveTrip {
  option: TripOption;
  /** Rides whose alert has fired. */
  alerted: number[];
}

export interface Progress {
  /** Index of the current ride among the option's rides. */
  leg: number;
  /** Index in that ride's stopIds of the last stop passed, -1 before the first; the next stop is passed + 1. */
  passed: number;
  /** Within ALERT_METRES of the stop before the ride's exit, or past it. */
  reached: boolean;
}

export const ALERT_METRES = 300;
const TRIP_KEY = 'mb:v1:trip';

export const rides = (option: TripOption): Ride[] => option.legs.filter((l): l is Ride => l.kind === 'ride');

/** Where `position` is on the trip: the nearest stop of any ride, and whether the bus has passed it. */
export function progress(option: TripOption, position: LatLon, stops: Map<string, LatLon>): Progress {
  const all = rides(option);
  const away = (id: string) => haversine(position, stops.get(id)!);
  const gap = (a: string, b: string) => haversine(stops.get(a)!, stops.get(b)!);
  let leg = 0;
  let at = 0;
  let best = Infinity;
  all.forEach((r, l) =>
    r.stopIds.forEach((id, i) => {
      const d = away(id);
      if (d < best) [best, leg, at] = [d, l, i];
    }),
  );
  const ids = all[leg].stopIds;
  const last = ids.length - 1;
  const past = at < last ? away(ids[at + 1]) <= gap(ids[at], ids[at + 1]) : away(ids[at - 1]) >= gap(ids[at - 1], ids[at]);
  const passed = past ? at : at - 1;
  return { leg, passed, reached: passed >= last - 1 || away(ids[last - 1]) <= ALERT_METRES };
}

export const alertDue = (trip: ActiveTrip, p: Progress): boolean => p.reached && !trip.alerted.includes(p.leg);

let inMemory: ActiveTrip | undefined;

export function loadTrip(): ActiveTrip | undefined {
  const saved = read<ActiveTrip | null>(TRIP_KEY, null);
  return inMemory || (Array.isArray(saved?.alerted) ? saved! : undefined);
}

export function saveTrip(trip: ActiveTrip): void {
  inMemory = trip;
  write(TRIP_KEY, trip);
}

export function endTrip(): void {
  inMemory = undefined;
  write(TRIP_KEY, null);
}

/** Notification permission is asked for here, on "Start trip", and nowhere else. */
export async function startTrip(option: TripOption): Promise<void> {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission();
  saveTrip({ option, alerted: [] });
}

export function alertGetOff(title: string, body: string): void {
  navigator.vibrate?.([200, 100, 200]);
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  // `renotify` is missing from TypeScript's NotificationOptions.
  const options = { body, tag: 'get-off', renotify: true } as NotificationOptions;
  navigator.serviceWorker?.ready.then((reg) => reg.showNotification(title, options)).catch(() => {});
}
