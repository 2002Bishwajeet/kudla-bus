import type { Route, Stop } from './types';

/** A number only old lists give (Wikipedia, the old CSV, the blog): no current source and no correction confirms it (issue 305). */
export const isUnconfirmed = (route: Route): boolean => route.numberConfidence === 'old';

/** The routes split into confirmed and unconfirmed, each in its order. */
export const byConfirmed = (routes: Route[]): { confirmed: Route[]; unconfirmed: Route[] } => ({
  confirmed: routes.filter((r) => !isUnconfirmed(r)),
  unconfirmed: routes.filter(isUnconfirmed),
});

/** For each route that shares both ends with another: a stop only it calls at, nearest its middle (1B via Mannagudda, 1C via Lalbagh). */
export function viaStops(routes: Route[]): Map<string, string> {
  const byEnds = new Map<string, Route[]>();
  for (const r of routes) {
    const ends = `${r.from}>${r.to}`;
    byEnds.set(ends, (byEnds.get(ends) || []).concat(r));
  }
  const via = new Map<string, string>();
  byEnds.forEach((group) => {
    if (group.length < 2) return;
    for (const r of group) {
      const others = new Set(group.filter((o) => o !== r).flatMap((o) => o.stopIds));
      const middle = (r.stopIds.length - 1) / 2;
      const own = r.stopIds
        .map((id, i) => ({ id, off: Math.abs(i - middle) }))
        .filter(({ id }) => !others.has(id))
        .sort((a, b) => a.off - b.off)[0];
      if (own) via.set(r.id, own.id);
    }
  });
  return via;
}

export const mostlyApprox = (route: Route, stopById: Map<string, Stop>): boolean =>
  route.stopIds.filter((id) => stopById.get(id)?.approx).length * 2 > route.stopIds.length;
