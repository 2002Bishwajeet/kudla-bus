// Which trip options to show, in what order (docs/SPEC.md → Routing, steps 6 and 7).
import type { TripOption } from './plan';

const MAX_OPTIONS = 3;
const WALK_FIRST_MIN = 10;
const WALK_LEAD_MIN = 5;
const CHANGE_LEAD_MIN = 10;

/**
 * Score plus 10 min per change: a trip with more changes only goes above one with fewer when it saves 10 min,
 * since every change is another wait (owner decision on #76).
 */
const rank = (o: TripOption) => o.scoreMin + CHANGE_LEAD_MIN * o.changes;

/**
 * The best 3 by rank. With a walk-only option: no bus trip that is no faster than walking or walks as far,
 * the walk always among the 3, and first when it takes 10 min or less unless a bus ranks more than 5 min better.
 */
export function prune(buses: TripOption[], walk?: TripOption): TripOption[] {
  buses.sort((a, b) => rank(a) - rank(b) || a.changes - b.changes);
  if (!walk) return buses.slice(0, MAX_OPTIONS);
  const kept = buses.filter((o) => o.scoreMin < walk.scoreMin && o.walkMetres < walk.walkMetres).slice(0, MAX_OPTIONS - 1);
  const lead = walk.scoreMin <= WALK_FIRST_MIN ? walk.scoreMin - WALK_LEAD_MIN : walk.scoreMin;
  kept.splice(kept.filter((o) => rank(o) < lead).length, 0, walk);
  return kept;
}
