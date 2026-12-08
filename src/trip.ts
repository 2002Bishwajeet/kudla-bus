// docs/SPEC.md → Get-off alert
import { haversine, type LatLon } from './routing/geo';
import type { Leg, TripOption } from './routing/plan';
import { read, write } from './storage';

export type Ride = Extract<Leg, { kind: 'ride' }>;

export interface ActiveTrip {
  option: TripOption;
  alerted: number[];
}

export interface Progress {
  leg: number;
  passed: number;
  reached: boolean;
}

export const ALERT_METRES = 300;
const TRIP_KEY = 'mb:v1:trip';

export const rides = (option: TripOption): Ride[] => option.legs.filter((l): l is Ride => l.kind === 'ride');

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
