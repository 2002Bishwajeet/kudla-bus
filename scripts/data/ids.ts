import { haversine, type LatLon } from '../../src/routing/geo';
import { normalise } from '../../src/routing/normalise';
import type { SearchKind } from '../../src/routing/search';
import type { Route } from '../../src/types';
import { sameEnds, sameRoute } from './drafts';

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

/**
 * The previous id each new stop or place keeps: that of the nearest previous one within SUCCESSOR_M with the same id
 * base, nearest pairs first, so a newcomer namesake never takes an id in use.
 */
export function keptIds<P extends LatLon & { id: string }, N extends LatLon>(
  previous: P[],
  previousBase: (p: P) => string,
  after: N[],
  base: (n: N) => string,
): Map<N, string> {
  const byBase = new Map<string, N[]>();
  for (const n of after) byBase.set(base(n), [...(byBase.get(base(n)) ?? []), n]);
  const pairs = previous
    .flatMap((p) => (byBase.get(previousBase(p)) ?? []).map((n) => ({ p, n, metres: haversine(p, n) })))
    .filter((x) => x.metres <= SUCCESSOR_M)
    .sort((a, b) => a.metres - b.metres);
  const kept = new Map<N, string>();
  const given = new Set<string>();
  for (const { p, n } of pairs) {
    if (kept.has(n) || given.has(p.id)) continue;
    kept.set(n, p.id);
    given.add(p.id);
  }
  return kept;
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
      const to = after.find((r) => r.number === old.number && sameEnds(stops, r.stopIds)) ?? after.find((r) => sameRoute(stops, r.stopIds));
      return to ? [{ kind: 'route' as const, from: old.id, to: to.id }] : [];
    });
}
