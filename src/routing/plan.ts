// Trip planner (docs/SPEC.md → Routing). Pure functions, no DOM: runs in the worker and in Node.
import { isUnconfirmed } from '../route-labels';
import type { Network, Operator, Route, Stop } from '../types';
import { rideEnds } from './boarding';
import { haversine, stopsWithin, walkMetres, type LatLon } from './geo';
import { prune } from './prune';
import { boardingExtraMin, CHANGE_MIN, rideMin, scoreTrip, walkMin } from './score';

export type Endpoint = LatLon | { stopId: string };

export type Leg =
  /** fromStop absent = from the origin point; toStop absent = to the destination point. */
  | { kind: 'walk'; fromStop?: string; toStop?: string; metres: number }
  /** stopIds in riding order, board and alight included; stops = stops ridden. */
  | { kind: 'ride'; routeId: string; boardStopId: string; alightStopId: string; stopIds: string[]; stops: number };

export interface TripOption {
  legs: Leg[];
  changes: number;
  walkMetres: number;
  scoreMin: number;
  /** Rides a route only old lists give: offered only when no trip on confirmed routes exists (issue 305). */
  unconfirmed?: true;
}

const ORIGIN_RADII = [800, 1500];
const DEST_RADII = [800];
const TRANSFER_WALK = 300;
const MAX_CANDIDATES = 500;
const MAX_DETOUR = 2.5;
const MAX_WALK = 2000;

interface Near {
  stopId: string;
  metres: number;
}
interface Index {
  stops: Map<string, Stop>;
  visits: Map<string, { route: Route; idx: number }[]>; // stopId → routes (and position) serving it
  nearby: Map<string, Near[]>; // stopId → other stops within TRANSFER_WALK
  metresFromFirstStop: Map<Route, number[]>;
}

const indexes = new WeakMap<Network, Index>();

function push<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Built once per network object, not per query. */
function indexFor(network: Network): Index {
  let ix = indexes.get(network);
  if (ix) return ix;
  const byId = new Map(network.stops.map((s) => [s.id, s]));
  ix = { stops: byId, visits: new Map(), nearby: new Map(), metresFromFirstStop: new Map() };
  for (const route of network.routes) {
    const along = [0];
    route.stopIds.forEach((stopId, idx) => {
      push(ix!.visits, stopId, { route, idx });
      if (idx) along.push(along[idx - 1] + haversine(byId.get(route.stopIds[idx - 1])!, byId.get(stopId)!));
    });
    ix.metresFromFirstStop.set(route, along);
  }
  const { stops } = network;
  for (let a = 0; a < stops.length; a++)
    for (let b = a + 1; b < stops.length; b++) {
      const metres = walkMetres(stops[a], stops[b]);
      if (metres > TRANSFER_WALK) continue;
      push(ix.nearby, stops[a].id, { stopId: stops[b].id, metres });
      push(ix.nearby, stops[b].id, { stopId: stops[a].id, metres });
    }
  indexes.set(network, ix);
  return ix;
}

/** A ride on `route` from position i to position j (j < i = riding a two-way route in reverse). */
interface Ride {
  route: Route;
  i: number;
  j: number;
  metres: number;
  min: number;
}

function rideOn(ix: Index, route: Route, i: number, j: number): Ride | undefined {
  const along = ix.metresFromFirstStop.get(route)!;
  const metres = Math.abs(along[j] - along[i]);
  if (metres > MAX_DETOUR * haversine(ix.stops.get(route.stopIds[i])!, ix.stops.get(route.stopIds[j])!)) return undefined;
  return { route, i, j, metres, min: rideMin(Math.abs(j - i), metres, route.headwayMin) };
}

interface Segment {
  ride: Ride;
}
/** A partial trip and its score so far. */
interface Part extends Segment {
  min: number;
}
interface Tail extends Part {
  walkEnd: number;
}
type ByRoute<T> = Map<string, Map<string, T>>; // stopId → routeId → best

function keepBest<T extends { min: number }>(map: ByRoute<T>, stopId: string, routeId: string, item: T) {
  let byRoute = map.get(stopId);
  if (!byRoute) map.set(stopId, (byRoute = new Map()));
  const old = byRoute.get(routeId);
  if (!old || item.min < old.min) byRoute.set(routeId, item);
}

/**
 * Calls visit(k) for every position k the route links to position `at`: the stops you can ride to from `at`
 * (or, with `arriving`, the stops you can ride from to reach `at`). Two-way routes also run in reverse.
 */
function eachLinked(route: Route, at: number, arriving: boolean, visit: (k: number) => void) {
  if (!arriving || !route.oneWay) for (let k = at + 1; k < route.stopIds.length; k++) visit(k);
  if (arriving || !route.oneWay) for (let k = at - 1; k >= 0; k--) visit(k);
}

function endpointStops(network: Network, nearby: Index['nearby'], e: Endpoint, radii: number[]): Near[] {
  if ('stopId' in e) return [{ stopId: e.stopId, metres: 0 }, ...(nearby.get(e.stopId) ?? [])];
  for (const r of radii) {
    const found = stopsWithin(network, e, r);
    if (found.length) return found.map(({ stop, metres }) => ({ stopId: stop.id, metres }));
  }
  return [];
}

/**
 * With `operator`, only that operator's routes are searched, so transfers between them are still found. Routes only old
 * lists give are searched only when no bus trip on confirmed routes exists (issue 305).
 */
export function plan(network: Network, from: Endpoint, to: Endpoint, operator?: Operator): TripOption[] {
  const ours = (route: Route) => !operator || route.operator === operator;
  const confirmed = search(network, from, to, (route) => ours(route) && !isUnconfirmed(route));
  return confirmed.some((o) => o.legs.some((l) => l.kind === 'ride')) ? confirmed : search(network, from, to, ours);
}

function search(network: Network, from: Endpoint, to: Endpoint, uses: (route: Route) => boolean): TripOption[] {
  const ix = indexFor(network);
  const { nearby } = ix;
  const visits = (stopId: string) => (ix.visits.get(stopId) ?? []).filter((v) => uses(v.route));
  const origins = endpointStops(network, nearby, from, ORIGIN_RADII);
  const dests = endpointStops(network, nearby, to, DEST_RADII);
  const boarding = boardingExtraMin(origins);

  // Best candidate per sequence of route numbers.
  const best = new Map<string, { segments: Segment[]; walkEnd: number; min: number }>();
  const add = (segments: Segment[], walkEnd: number, min: number) => {
    const key = segments.map((s) => s.ride.route.number).join('>');
    const old = best.get(key);
    if (old ? min < old.min : best.size < MAX_CANDIDATES) best.set(key, { segments, walkEnd, min });
  };

  // First ride: alighting stop → route → best (walk from origin + ride).
  const heads: ByRoute<Part> = new Map();
  for (const o of origins)
    for (const { route, idx } of visits(o.stopId))
      eachLinked(route, idx, false, (k) => {
        const ride = rideOn(ix, route, idx, k);
        if (ride) keepBest(heads, route.stopIds[k], route.id, { ride, min: walkMin(o.metres) + boarding.get(o.stopId)! + ride.min });
      });

  // Last ride: stop you can be at (board stop, or a stop within a short walk of it) → route → best (walk + ride + walk on).
  const tails: ByRoute<Tail> = new Map();
  for (const d of dests)
    for (const { route, idx } of visits(d.stopId))
      eachLinked(route, idx, true, (k) => {
        const ride = rideOn(ix, route, k, idx);
        if (!ride) return;
        const min = ride.min + walkMin(d.metres);
        const boardStop = route.stopIds[k];
        keepBest(tails, boardStop, route.id, { ride, walkEnd: d.metres, min });
        for (const n of nearby.get(boardStop) ?? [])
          keepBest(tails, n.stopId, route.id, { ride, walkEnd: d.metres, min: min + walkMin(n.metres) });
      });

  // Direct trips.
  for (const d of dests)
    for (const head of heads.get(d.stopId)?.values() ?? []) add([head], d.metres, head.min + walkMin(d.metres));

  // One change: at a shared stop, or after a walk of up to 300 m (folded into the tail).
  for (const [stopId, byRoute] of heads) {
    const atStop = tails.get(stopId);
    if (!atStop) continue;
    for (const head of byRoute.values())
      for (const tail of atStop.values())
        if (head.ride.route.number !== tail.ride.route.number) add([head, tail], tail.walkEnd, head.min + tail.min + CHANGE_MIN);
  }

  // Two changes, only when nothing shorter exists: a middle ride from where a head ends (or a short walk from it)
  // to where a tail starts. For each alighting point take the best of the boardings seen so far along the route.
  if (!best.size) {
    type Reach = { head: Part; min: number };
    const reach: ByRoute<Reach> = new Map();
    for (const [stopId, byRoute] of heads)
      for (const head of byRoute.values()) {
        keepBest(reach, stopId, head.ride.route.id, { head, min: head.min });
        for (const n of nearby.get(stopId) ?? [])
          keepBest(reach, n.stopId, head.ride.route.id, { head, min: head.min + walkMin(n.metres) });
      }

    const scan = (route: Route, order: number[]) => {
      const boards: { at: Reach; i: number }[] = [];
      for (const k of order) {
        const stopId = route.stopIds[k];
        const here = tails.get(stopId);
        if (here) {
          let mid: { at: Reach; ride: Ride; min: number } | undefined;
          for (const { at, i } of boards) {
            const ride = rideOn(ix, route, i, k);
            if (ride && (!mid || at.min + ride.min < mid.min)) mid = { at, ride, min: at.min + ride.min };
          }
          if (mid)
            for (const tail of here.values())
              if (tail.ride.route.number !== route.number)
                add([mid.at.head, { ride: mid.ride }, tail], tail.walkEnd, mid.min + 2 * CHANGE_MIN + tail.min);
        }
        let board: Reach | undefined;
        for (const at of reach.get(stopId)?.values() ?? [])
          if (at.head.ride.route.number !== route.number && (!board || at.min < board.min)) board = at;
        if (board) boards.push({ at: board, i: k });
      }
    };
    for (const route of network.routes.filter(uses)) {
      const order = route.stopIds.map((_, k) => k);
      scan(route, order);
      if (!route.oneWay) scan(route, order.reverse());
    }
  }

  const pointOf = (e: Endpoint): LatLon => ('stopId' in e ? ix.stops.get(e.stopId)! : e);
  const [start, end] = [pointOf(from), pointOf(to)];
  const walked = walkMetres(start, end);
  const walk: TripOption | undefined =
    walked <= MAX_WALK ? { legs: [{ kind: 'walk', metres: walked }], changes: 0, walkMetres: walked, scoreMin: walkMin(walked) } : undefined;
  const options = [...best.values()].map(({ segments, walkEnd }) => toOption(ix, segments, walkEnd, start, end));
  return prune(options, walk, boarding, origins[0]?.stopId);
}

function toOption(ix: Index, segments: Segment[], walkEnd: number, start: LatLon, end: LatLon): TripOption {
  const legs: Leg[] = [];
  const walks: number[] = [];
  let prev: string | undefined; // undefined = the origin point
  let at = start;
  for (const { ride } of segments) {
    const { route, i, j } = ride;
    const stopIds = i < j ? route.stopIds.slice(i, j + 1) : route.stopIds.slice(j, i + 1).reverse();
    const board = stopIds[0];
    const alight = stopIds[stopIds.length - 1];
    const leg = { kind: 'ride' as const, routeId: route.id, boardStopId: board, alightStopId: alight, stopIds, stops: stopIds.length - 1 };
    const ends = rideEnds(ix.stops, leg, route);
    const metres = walkMetres(at, ends.board);
    if (metres > 0 || (prev !== undefined && prev !== board)) legs.push({ kind: 'walk', fromStop: prev, toStop: board, metres });
    legs.push(leg);
    walks.push(metres);
    prev = alight;
    at = ends.alight;
  }
  const metresEnd = walkEnd && walkMetres(at, end);
  if (metresEnd > 0) legs.push({ kind: 'walk', fromStop: prev, metres: metresEnd });
  const walk = walks.reduce((sum, m) => sum + m, metresEnd);
  const rides = segments.map(({ ride }) => ({ stops: Math.abs(ride.j - ride.i), metres: ride.metres, headwayMin: ride.route.headwayMin }));
  const unconfirmed = segments.some(({ ride }) => isUnconfirmed(ride.route));
  return { legs, changes: segments.length - 1, walkMetres: walk, scoreMin: scoreTrip(walk, rides), ...(unconfirmed && { unconfirmed }) };
}
