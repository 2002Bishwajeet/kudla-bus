import type { NetworkData } from '../data';
import type { TripOption } from '../routing/plan';
import { rides } from '../trip';
import type { Route, Stop } from '../types';

/** One answer on the map: its bus lines (stops in riding order) and the stops it names. */
export interface MapAnswer {
  lines: Stop[][];
  stops: Stop[];
}

const stopsOf = (data: NetworkData, ids: string[]): Stop[] => ids.flatMap((id) => data.stopById.get(id) || []);

export const stopAnswer = (stop: Stop): MapAnswer => ({ lines: [], stops: [stop] });

export function routeAnswer(data: NetworkData, route: Route): MapAnswer {
  const line = stopsOf(data, route.stopIds);
  return { lines: [line], stops: line };
}

export function tripAnswer(data: NetworkData, option: TripOption): MapAnswer {
  const all = rides(option);
  const named = all.flatMap((r) => [r.boardStopId, r.alightStopId]);
  return {
    lines: all.map((r) => stopsOf(data, r.stopIds)),
    stops: stopsOf(data, named.filter((id, i) => named.indexOf(id) === i)),
  };
}
