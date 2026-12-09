// docs/SPEC.md → Boarding points.
import type { Ride } from '../trip';
import type { BoardingPoint, Route, Stop } from '../types';
import type { LatLon } from './geo';

export type Spot = LatLon & Pick<Stop, 'points'>;

/**
 * Where a bus on `routeId` heading for `nextStopId` stops at `stop`: a point for the route and that direction, else
 * one for that direction that names no other route, else one for the route that names no other direction, else the
 * stop itself.
 */
export function boardingPoint(stop: Spot, routeId: string, nextStopId?: string): LatLon {
  const points = stop.points ?? [];
  const toward = (p: BoardingPoint) => !!nextStopId && p.toward === nextStopId;
  const serves = (p: BoardingPoint) => !!p.routes?.includes(routeId);
  return (
    points.find((p) => serves(p) && toward(p)) ??
    points.find((p) => toward(p) && !p.routes) ??
    points.find((p) => serves(p) && !(nextStopId && p.toward)) ??
    stop
  );
}

/** The stop the bus heads for after the ride's last stop; undefined at the end of the route. */
export function towardAfter(route: Route | undefined, ride: Ride): string | undefined {
  const ids = route?.stopIds ?? [];
  const before = ride.stopIds[ride.stopIds.length - 2];
  for (let k = 0; k < ids.length; k++) {
    if (ids[k] !== ride.alightStopId) continue;
    if (ids[k - 1] === before) return ids[k + 1];
    if (ids[k + 1] === before) return ids[k - 1];
  }
  return undefined;
}

/** Where the ride boards and where it lets you off. Without `route` the get-off point ignores direction. */
export function rideEnds(stops: Map<string, Spot>, ride: Ride, route?: Route): { board: LatLon; alight: LatLon } {
  return {
    board: boardingPoint(stops.get(ride.boardStopId)!, ride.routeId, ride.stopIds[1]),
    alight: boardingPoint(stops.get(ride.alightStopId)!, ride.routeId, towardAfter(route, ride)),
  };
}

const placedAt = new WeakMap<LatLon, Stop>();

/** The stop moved to its boarding point; the same object for the same point, so the map's effects don't re-run. */
export function placed(stop: Stop, point: LatLon): Stop {
  if (point === stop) return stop;
  let copy = placedAt.get(point);
  if (!copy) {
    const { approx: _, ...rest } = stop;
    copy = { ...rest, lat: point.lat, lon: point.lon };
    placedAt.set(point, copy);
  }
  return copy;
}
