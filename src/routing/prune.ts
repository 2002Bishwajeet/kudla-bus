// Which trip options to show, in what order (docs/SPEC.md → Routing, steps 6 and 7).
import type { TripOption } from './plan';

const MAX_OPTIONS = 3;
const WALK_FIRST_MIN = 10;
const WALK_LEAD_MIN = 5;

/**
 * The best 3, sorted by score. With a walk-only option: no bus trip that is no faster than walking or walks as far,
 * the walk always among the 3, and first when it takes 10 min or less unless a bus is more than 5 min faster.
 */
export function prune(buses: TripOption[], walk?: TripOption): TripOption[] {
  buses.sort((a, b) => a.scoreMin - b.scoreMin || a.changes - b.changes);
  if (!walk) return buses.slice(0, MAX_OPTIONS);
  const kept = buses.filter((o) => o.scoreMin < walk.scoreMin && o.walkMetres < walk.walkMetres).slice(0, MAX_OPTIONS - 1);
  const lead = walk.scoreMin <= WALK_FIRST_MIN ? walk.scoreMin - WALK_LEAD_MIN : walk.scoreMin;
  kept.splice(kept.filter((o) => o.scoreMin < lead).length, 0, walk);
  return kept;
}
