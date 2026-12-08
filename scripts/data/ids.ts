// The id history (data/manual/id-history.json): every stop, place or route id a build changed, so old links still open (#97).
import { haversine, type LatLon } from '../../src/routing/geo';
import { normalise } from '../../src/routing/normalise';
import type { SearchKind } from '../../src/routing/search';
import type { Network, Route } from '../../src/types';
import { sameEnds, sameRoute } from './drafts';

export interface IdChange {
  kind: SearchKind;
  from: string;
  to: string;
}
export type Moved = Network['moved'];
type Ids = Record<SearchKind, Set<string>>;

/** A stop or place that lost its id became the nearest one within this distance that shares one of its names. */
const SUCCESSOR_M = 800;
const KINDS: SearchKind[] = ['stop', 'place', 'route'];

/** Each id the history moved, old → current, following later moves; ids in use and ids that lead nowhere are left out. */
export function movedIds(history: IdChange[], current: Ids): Moved {
  const moved: Moved = { stop: {}, place: {}, route: {} };
  for (const kind of KINDS) {
    const next = new Map(history.filter((c) => c.kind === kind).map((c) => [c.from, c.to]));
    for (const from of next.keys()) {
      let id = from;
      for (const seen = new Set<string>(); !current[kind].has(id) && next.has(id) && !seen.has(id); id = next.get(id)!) seen.add(id);
      if (id !== from && current[kind].has(id)) moved[kind][from] = id;
    }
  }
  return moved;
}

/** `history` plus the changes it does not already end on. */
export function record(history: IdChange[], changes: IdChange[]): IdChange[] {
  const latest = new Map(history.map((h) => [`${h.kind} ${h.from}`, h.to]));
  return [...history, ...changes.filter((c) => latest.get(`${c.kind} ${c.from}`) !== c.to)];
}

/** The id each gone stop or place took: the nearest new one that shares a name with it. */
export function successors<T extends LatLon & { id: string }>(kind: SearchKind, before: T[], after: T[], names: (x: T) => string[]): IdChange[] {
  const ids = new Set(after.map((x) => x.id));
  const named = (x: T) => new Set(names(x).map(normalise));
  return before
    .filter((old) => !ids.has(old.id))
    .flatMap((old) => {
      const own = named(old);
      const to = after
        .filter((x) => haversine(old, x) <= SUCCESSOR_M && [...named(x)].some((n) => own.has(n)))
        .sort((a, b) => haversine(old, a) - haversine(old, b))[0];
      return to ? [{ kind, from: old.id, to: to.id }] : [];
    });
}

/** The id each gone route took: the route with its number and ends, else a renumbering of it. `stopNow` gives a stop's new id. */
export function routeSuccessors(before: Route[], after: Route[], stopNow: (id: string) => string): IdChange[] {
  const ids = new Set(after.map((r) => r.id));
  return before
    .filter((old) => !ids.has(old.id))
    .flatMap((old) => {
      const stops = old.stopIds.map(stopNow);
      const to =
        after.find((r) => r.number === old.number && sameEnds(stops, r.stopIds, (a, b) => a === b)) ?? after.find((r) => sameRoute(stops, r.stopIds));
      return to ? [{ kind: 'route' as const, from: old.id, to: to.id }] : [];
    });
}
