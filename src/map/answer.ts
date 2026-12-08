import type { NetworkData } from '../data';
import type { TripOption } from '../routing/plan';
import { rides, type ActiveTrip } from '../trip';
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
const unique = (ids: string[]) => ids.filter((id, i) => ids.indexOf(id) === i);

export const stopAnswer = (stop: Stop): MapAnswer => ({ lines: [], stops: [stop] });

export function routeAnswer(data: NetworkData, route: Route): MapAnswer {
  const line = stopsOf(data, route.stopIds);
  return { lines: [line], stops: line };
}

export function tripAnswer(data: NetworkData, option: TripOption): MapAnswer {
  const all = rides(option);
  return {
    lines: all.map((r) => stopsOf(data, r.stopIds)),
    stops: stopsOf(data, unique(all.flatMap((r) => [r.boardStopId, r.alightStopId]))),
    along: stopsOf(data, unique(all.flatMap((r) => r.stopIds))),
  };
}

export function tripFocus(data: NetworkData, { option, leg, phase, passed }: ActiveTrip): TripFocus {
  const ride = rides(option)[leg];
  const next = data.stopById.get(ride.stopIds[passed + 1]);
  const exit = data.stopById.get(ride.alightStopId);
  if (phase === 'toBoard') {
    const board = data.stopById.get(ride.boardStopId);
    return { next, target: board, walkTo: board, exit };
  }
  if (phase === 'nearGetOff') return { next, target: exit, exit, getOffSoon: true };
  return phase === 'onBoard' ? { next, target: next, exit, minZoom: ON_BOARD_MIN_ZOOM } : { next, exit };
}
