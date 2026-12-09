import type { NetworkData } from '../data';
import { placed, rideEnds } from '../routing/boarding';
import type { TripOption } from '../routing/plan';
import { rides, type ActiveTrip, type Ride } from '../trip';
import type { Route, Stop } from '../types';

export interface MapAnswer {
  lines: Stop[][];
  stops: Stop[];
  /** Every stop on the lines, drawn small and unnamed. */
  along?: Stop[];
}

export interface TripFocus {
  next?: Stop;
  /** Kept in view with my location while the map follows me; without it the map centres on me. */
  target?: Stop;
  walkTo?: Stop;
  /** Where this ride ends, drawn unlike any other stop. */
  exit?: Stop;
  getOffSoon?: boolean;
  /** On board the camera stays at least this close, even when the target is far, so street names stay readable. */
  minZoom?: number;
}

const ON_BOARD_MIN_ZOOM = 13;

const stopsOf = (data: NetworkData, ids: string[]): Stop[] => ids.flatMap((id) => data.stopById.get(id) || []);
const samePlace = (a: Stop, b: Stop) => a.id === b.id && a.lat === b.lat && a.lon === b.lon;
const unique = (stops: Stop[]) => stops.filter((s, i) => stops.findIndex((x) => samePlace(x, s)) === i);

function rideLine(data: NetworkData, ride: Ride): Stop[] {
  const { board, alight } = rideEnds(data.stopById, ride, data.routeById.get(ride.routeId));
  const line = stopsOf(data, ride.stopIds);
  const last = line.length - 1;
  return line.map((s, k) => (k === 0 ? placed(s, board) : k === last ? placed(s, alight) : s));
}

export const stopAnswer = (...stops: Stop[]): MapAnswer => ({ lines: [], stops });

export function routeAnswer(data: NetworkData, route: Route): MapAnswer {
  const line = stopsOf(data, route.stopIds);
  return { lines: [line], stops: line };
}

export function tripAnswer(data: NetworkData, option: TripOption): MapAnswer {
  const lines = rides(option).map((r) => rideLine(data, r));
  return {
    lines,
    stops: unique(lines.flatMap((l) => [l[0], l[l.length - 1]])),
    along: unique(lines.flat()),
  };
}

export function tripFocus(data: NetworkData, { option, leg, phase, passed }: ActiveTrip): TripFocus {
  const line = rideLine(data, rides(option)[leg]);
  const next = line[passed + 1];
  const exit = line[line.length - 1];
  if (phase === 'toBoard') return { next, target: line[0], walkTo: line[0], exit };
  if (phase === 'nearGetOff') return { next, target: exit, exit, getOffSoon: true };
  return phase === 'onBoard' ? { next, target: next, exit, minZoom: ON_BOARD_MIN_ZOOM } : { next, exit };
}
