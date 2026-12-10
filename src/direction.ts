import { towards } from './report';
import { boardingPoint, type Spot } from './routing/boarding';
import type { Ride } from './trip';
import type { Route } from './types';

export interface Heading {
  route: Route;
  next: string;
  back: boolean;
  after: string[];
}

export interface DirectionGroup {
  next?: string;
  far?: string;
  routes: Route[];
  back: Set<string>;
}

export function headings(route: Route, stopId: string): Heading[] {
  const ids = route.stopIds;
  const i = ids.indexOf(stopId);
  return towards(route, stopId).map((next) => {
    const back = next !== ids[i + 1];
    return { route, next, back, after: back ? ids.slice(0, i).reverse() : ids.slice(i + 1) };
  });
}

export const headsign = ({ route, back }: Heading): string => (back ? route.from : route.to);

export const rideHeading = (route: Route, ride: Ride): Heading | undefined =>
  headings(route, ride.boardStopId).find((h) => h.next === ride.stopIds[1]);

export const boardsAtPoint = (stop: Spot, ride: Ride): boolean => boardingPoint(stop, ride.routeId, ride.stopIds[1]) !== stop;

function furthestShared(group: Heading[]): string | undefined {
  const [first] = group;
  let n = first.after.length;
  for (const { after } of group) {
    let k = 0;
    while (k < n && after[k] === first.after[k]) k++;
    n = k;
  }
  return n > 1 ? first.after[n - 1] : undefined;
}

export function byDirection(routes: Route[], stopId: string): DirectionGroup[] {
  const ways = new Map<string, Heading[]>();
  const ending: Route[] = [];
  for (const route of routes) {
    const hs = headings(route, stopId);
    if (!hs.length) ending.push(route);
    for (const h of hs) {
      const group = ways.get(h.next) ?? [];
      if (!group.some((g) => g.route === route)) group.push(h);
      ways.set(h.next, group);
    }
  }
  const groups: DirectionGroup[] = [...ways]
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([next, hs]) => ({
      next,
      far: furthestShared(hs),
      routes: hs.map((h) => h.route),
      back: new Set(hs.filter((h) => h.back).map((h) => h.route.id)),
    }));
  return ending.length ? [...groups, { routes: ending, back: new Set() }] : groups;
}
