// Trip planner (docs/SPEC.md → Routing). Pure functions, no DOM: runs in the worker and in Node.
import type { Network, Operator, Route } from '../types';
import { stopsWithin, walkMetres, type LatLon } from './geo';
import { CHANGE_MIN, rideMin, scoreTrip, STOP_MIN, walkMin } from './score';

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
}

const ORIGIN_RADII = [800, 1500];
const DEST_RADII = [800];
const TRANSFER_WALK = 300;
const MAX_CANDIDATES = 500;
const MAX_OPTIONS = 3;

interface Near {
  stopId: string;
  metres: number;
}
interface Index {
  visits: Map<string, { route: Route; idx: number }[]>; // stopId → routes (and position) serving it
  nearby: Map<string, Near[]>; // stopId → other stops within TRANSFER_WALK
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
  ix = { visits: new Map(), nearby: new Map() };
  for (const route of network.routes) route.stopIds.forEach((stopId, idx) => push(ix!.visits, stopId, { route, idx }));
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
}
interface Segment {
  walkBefore: number;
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

function endpointStops(network: Network, e: Endpoint, radii: number[]): Near[] {
  if ('stopId' in e) return [{ stopId: e.stopId, metres: 0 }];
  for (const r of radii) {
    const found = stopsWithin(network, e, r);
    if (found.length) return found.map(({ stop, metres }) => ({ stopId: stop.id, metres }));
  }
  return [];
}

/** With `operator`, only that operator's routes are searched, so transfers between them are still found. */
export function plan(network: Network, from: Endpoint, to: Endpoint, operator?: Operator): TripOption[] {
  const { visits: all, nearby } = indexFor(network);
  const uses = (route: Route) => !operator || route.operator === operator;
  const visits = (stopId: string) => (all.get(stopId) ?? []).filter((v) => uses(v.route));
  const origins = endpointStops(network, from, ORIGIN_RADII);
  const dests = endpointStops(network, to, DEST_RADII);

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
      eachLinked(route, idx, false, (k) =>
        keepBest(heads, route.stopIds[k], route.id, {
          walkBefore: o.metres,
          ride: { route, i: idx, j: k },
          min: walkMin(o.metres) + rideMin(Math.abs(k - idx), route.headwayMin),
        }),
      );

  // Last ride: stop you can be at (board stop, or a stop within a short walk of it) → route → best (walk + ride + walk on).
  const tails: ByRoute<Tail> = new Map();
  for (const d of dests)
    for (const { route, idx } of visits(d.stopId))
      eachLinked(route, idx, true, (k) => {
        const min = rideMin(Math.abs(idx - k), route.headwayMin) + walkMin(d.metres);
        const boardStop = route.stopIds[k];
        const ride = { route, i: k, j: idx };
        keepBest(tails, boardStop, route.id, { walkBefore: 0, ride, walkEnd: d.metres, min });
        for (const n of nearby.get(boardStop) ?? [])
          keepBest(tails, n.stopId, route.id, { walkBefore: n.metres, ride, walkEnd: d.metres, min: min + walkMin(n.metres) });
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
  // to where a tail starts. For each alighting point keep the best boarding seen so far along the route.
  if (!best.size) {
    type Reach = { head: Part; walkBefore: number; min: number };
    const reach: ByRoute<Reach> = new Map();
    for (const [stopId, byRoute] of heads)
      for (const head of byRoute.values()) {
        keepBest(reach, stopId, head.ride.route.id, { head, walkBefore: 0, min: head.min });
        for (const n of nearby.get(stopId) ?? [])
          keepBest(reach, n.stopId, head.ride.route.id, { head, walkBefore: n.metres, min: head.min + walkMin(n.metres) });
      }

    const scan = (route: Route, order: number[]) => {
      let board: { at: Reach; i: number; t: number; val: number } | undefined;
      for (let t = 0; t < order.length; t++) {
        const k = order[t];
        const stopId = route.stopIds[k];
        if (board)
          for (const tail of tails.get(stopId)?.values() ?? []) {
            if (tail.ride.route.number === route.number) continue;
            const middle: Segment = { walkBefore: board.at.walkBefore, ride: { route, i: board.i, j: k } };
            const min = board.at.min + rideMin(t - board.t, route.headwayMin) + 2 * CHANGE_MIN + tail.min;
            add([board.at.head, middle, tail], tail.walkEnd, min);
          }
        for (const at of reach.get(stopId)?.values() ?? []) {
          if (at.head.ride.route.number === route.number) continue;
          const val = at.min - STOP_MIN * t; // the ride's cost grows by STOP_MIN per stop, so this ranks boardings
          if (!board || val < board.val) board = { at, i: k, t, val };
        }
      }
    };
    for (const route of network.routes.filter(uses)) {
      const order = route.stopIds.map((_, k) => k);
      scan(route, order);
      if (!route.oneWay) scan(route, order.reverse());
    }
  }

  return [...best.values()]
    .map(({ segments, walkEnd }) => toOption(segments, walkEnd))
    .sort((a, b) => a.scoreMin - b.scoreMin || a.changes - b.changes)
    .slice(0, MAX_OPTIONS);
}

function toOption(segments: Segment[], walkEnd: number): TripOption {
  const legs: Leg[] = [];
  let walk = walkEnd;
  let prev: string | undefined; // undefined = the origin point
  for (const { walkBefore, ride } of segments) {
    const { route, i, j } = ride;
    const stopIds = i < j ? route.stopIds.slice(i, j + 1) : route.stopIds.slice(j, i + 1).reverse();
    const board = stopIds[0];
    const alight = stopIds[stopIds.length - 1];
    if (walkBefore > 0 || (prev !== undefined && prev !== board)) legs.push({ kind: 'walk', fromStop: prev, toStop: board, metres: walkBefore });
    legs.push({ kind: 'ride', routeId: route.id, boardStopId: board, alightStopId: alight, stopIds, stops: stopIds.length - 1 });
    walk += walkBefore;
    prev = alight;
  }
  if (walkEnd > 0) legs.push({ kind: 'walk', fromStop: prev, metres: walkEnd });
  const rides = segments.map(({ ride }) => ({ stops: Math.abs(ride.j - ride.i), headwayMin: ride.route.headwayMin }));
  return { legs, changes: segments.length - 1, walkMetres: walk, scoreMin: scoreTrip(walk, rides) };
}
