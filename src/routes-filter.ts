import { normalise } from './routing/normalise';
import { atWordStart } from './routing/search';
import type { Route, Stop } from './types';

const byNumber = (a: Route, b: Route) => a.number.localeCompare(b.number, 'en', { numeric: true });

/** Routes whose number starts with the query, then routes calling at a stop whose name does; all of them, by number, for no query. */
export function filterRoutes(routes: Route[], stopById: Map<string, Stop>, query: string): Route[] {
  const sorted = routes.slice().sort(byNumber);
  const q = normalise(query);
  if (!q) return sorted;
  const stops = new Set<string>();
  stopById.forEach((s) => {
    if ([s.name.en, s.name.kn, s.name.hi, ...s.aliases].some((n) => n && atWordStart(normalise(n), q))) stops.add(s.id);
  });
  const byNum: Route[] = [];
  const byStop: Route[] = [];
  for (const r of sorted) {
    if (normalise(r.number).startsWith(q)) byNum.push(r);
    else if (r.stopIds.some((id) => stops.has(id))) byStop.push(r);
  }
  return byNum.concat(byStop);
}
