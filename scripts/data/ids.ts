import { haversine, type LatLon } from '../../src/routing/geo';
import { normalise } from '../../src/routing/normalise';
import type { SearchKind } from '../../src/routing/search';
import type { Route } from '../../src/types';
import { sameRoute, shareInOrder } from './drafts';
import { sameEnds } from './route-draft';

export interface IdChange {
  kind: SearchKind;
  from: string;
  to: string;
}

/** A stop or place that lost its id became the nearest one within this distance that shares one of its names. */
const SUCCESSOR_M = 800;

/** Each `kind` id the history moved, old → current, following later moves; ids in use and ids that lead nowhere are left out. */
export function movedIds(history: IdChange[], kind: SearchKind, current: Set<string>): Record<string, string> {
  const moved: Record<string, string> = {};
  const next = new Map(history.filter((c) => c.kind === kind).map((c) => [c.from, c.to]));
  for (const from of next.keys()) {
    let id = from;
    for (const seen = new Set<string>(); !current.has(id) && next.has(id) && !seen.has(id); id = next.get(id)!) seen.add(id);
    if (id !== from && current.has(id)) moved[from] = id;
  }
  return moved;
}

/** `history` plus the changes it does not already end on. */
export function record(history: IdChange[], changes: IdChange[]): IdChange[] {
  const latest = new Map(history.map((h) => [`${h.kind} ${h.from}`, h.to]));
  return [...history, ...changes.filter((c) => latest.get(`${c.kind} ${c.from}`) !== c.to)];
}

const likeness = (a: string[], b: string[]) => shareInOrder(a, b) + shareInOrder(b, a);

/** Each previous id given to at most one new item, taking the pairs in order. */
function keep<N>(pairs: { id: string; n: N }[]): Map<N, string> {
  const kept = new Map<N, string>();
  const given = new Set<string>();
  for (const { id, n } of pairs) {
    if (kept.has(n) || given.has(id)) continue;
    kept.set(n, id);
    given.add(id);
  }
  return kept;
}

/**
 * The previous id each new stop or place keeps: that of the nearest previous one within SUCCESSOR_M with the same id
 * base, nearest pairs first, so a newcomer namesake never takes an id in use. New ones `first` holds are paired before the rest.
 */
export function keptIds<P extends LatLon & { id: string }, N extends LatLon>(
  previous: P[],
  previousBase: (p: P) => string,
  after: N[],
  base: (n: N) => string,
  first: (n: N) => boolean = () => false,
): Map<N, string> {
  const byBase = new Map<string, N[]>();
  for (const n of after) byBase.set(base(n), [...(byBase.get(base(n)) ?? []), n]);
  const pairs = previous
    .flatMap((p) => (byBase.get(previousBase(p)) ?? []).map((n) => ({ id: p.id, n, metres: haversine(p, n) })))
    .filter((x) => x.metres <= SUCCESSOR_M)
    .sort((a, b) => Number(first(b.n)) - Number(first(a.n)) || a.metres - b.metres);
  return keep(pairs);
}

/**
 * The previous id each route keeps: that of a previous route it still runs (`sameRoute`, old stops through `stopNow`) whose
 * id is still its id base or a -2, -3 of it, likest stops first, so a newcomer namesake never takes an id in use.
 * `after` comes in the order its suffixes are claimed in, so namesakes on the same stops keep theirs.
 */
export function keptRouteIds(previous: Route[], after: Route[], base: (r: Route) => string, stopNow: (id: string) => string): Map<Route, string> {
  const bySuffix = [...previous].sort((a, b) => a.id.length - b.id.length || (a.id < b.id ? -1 : 1));
  const pairs = bySuffix.flatMap((p) => {
    const stops = p.stopIds.map(stopNow);
    return after
      .filter((r) => new RegExp(`^${base(r)}(-\\d+)?$`).test(p.id) && sameRoute(stops, r.stopIds))
      .map((r) => ({ id: p.id, n: r, likeness: likeness(stops, r.stopIds) }));
  });
  return keep(pairs.sort((a, b) => b.likeness - a.likeness));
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

/** The id each gone route took: the likest route with its number and ends, else the likest renumbering of it. `stopNow` gives a stop's new id. */
export function routeSuccessors(before: Route[], after: Route[], stopNow: (id: string) => string): IdChange[] {
  const ids = new Set(after.map((r) => r.id));
  return before
    .filter((old) => !ids.has(old.id))
    .flatMap((old) => {
      const stops = old.stopIds.map(stopNow);
      const likest = (fits: (r: Route) => boolean) => after.filter(fits).sort((a, b) => likeness(stops, b.stopIds) - likeness(stops, a.stopIds))[0];
      const to = likest((r) => r.number === old.number && sameEnds(stops, r.stopIds)) ?? likest((r) => sameRoute(stops, r.stopIds));
      return to ? [{ kind: 'route' as const, from: old.id, to: to.id }] : [];
    });
}
