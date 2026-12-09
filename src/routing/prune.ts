// Which trip options to show, in what order (docs/SPEC.md → Routing, steps 6 and 7).
import type { TripOption } from './plan';

const MAX_OPTIONS = 3;
const WALK_FIRST_MIN = 10;
const WALK_LEAD_MIN = 5;
const CHANGE_LEAD_MIN = 10;
const NEAREST_STOP_WITHIN_MIN = 10;

const firstRide = (o: TripOption) => o.legs.find((l) => l.kind === 'ride')!;

/**
 * The best 3 by rank: score plus 10 min per change (a trip with more changes only goes above one with fewer when it
 * saves 10 min, since every change is another wait: owner decision on #76), plus `boarding` minutes for its first stop.
 * No two board at the same stop and get off the first bus at the same stop: only the best of those is kept (spec: Routing step 6). The
 * best trip from the `nearest` stop is always among them when it ranks within 10 min of the best.
 *
 * With a walk-only option: no bus trip that is no faster than walking or walks as far, the walk always among the 3,
 * and first when it takes 10 min or less unless a bus ranks more than 5 min better.
 */
export function prune(buses: TripOption[], walk?: TripOption, boarding = new Map<string, number>(), nearest?: string): TripOption[] {
  const rank = (o: TripOption) => o.scoreMin + CHANGE_LEAD_MIN * o.changes + (boarding.get(firstRide(o).boardStopId) ?? 0);
  const firstRides = new Set<string>();
  const distinct = buses
    .filter((o) => !walk || (o.scoreMin < walk.scoreMin && o.walkMetres < walk.walkMetres))
    .sort((a, b) => rank(a) - rank(b) || a.changes - b.changes)
    .filter((o) => {
      const { boardStopId, alightStopId } = firstRide(o);
      const key = `${boardStopId}>${alightStopId}`;
      if (firstRides.has(key)) return false;
      firstRides.add(key);
      return true;
    });
  const kept = distinct.slice(0, walk ? MAX_OPTIONS - 1 : MAX_OPTIONS);
  const local = distinct.find((o) => firstRide(o).boardStopId === nearest);
  if (local && !kept.includes(local) && rank(local) - rank(kept[0]) <= NEAREST_STOP_WITHIN_MIN) kept[kept.length - 1] = local;
  if (!walk) return kept;
  const lead = walk.scoreMin <= WALK_FIRST_MIN ? walk.scoreMin - WALK_LEAD_MIN : walk.scoreMin;
  kept.splice(kept.filter((o) => rank(o) < lead).length, 0, walk);
  return kept;
}
