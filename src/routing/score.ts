// Trip score in rough minutes, lower is better (spec → Routing, step 5).

const STOP_MIN = 2.5;
const BUS_KMH = 18;
export const CHANGE_MIN = 10;

export const walkMin = (metres: number): number => metres / 75;

/** Riding: stops × 2.5 or the ridden distance at 18 km/h, whichever is longer, plus the wait: half the headway, or 20 when irregular or unknown. */
export const rideMin = (stops: number, metres: number, headwayMin?: number): number =>
  Math.max(stops * STOP_MIN, (metres * 60) / (BUS_KMH * 1000)) + (headwayMin ? headwayMin / 2 : 20);

export function scoreTrip(walkMetres: number, rides: { stops: number; metres: number; headwayMin?: number }[]): number {
  let min = walkMin(walkMetres) + CHANGE_MIN * (rides.length - 1);
  for (const r of rides) min += rideMin(r.stops, r.metres, r.headwayMin);
  return min;
}

const FIRST_WALK_WEIGHT = 2;
const STOP_PASSED_MIN = 1;

/**
 * Ranking only, never shown (spec: Routing step 5): riders would rather board where they stand. Per candidate first stop, the minutes
 * to add to a trip boarding there: the walk to it counts FIRST_WALK_WEIGHT times, plus a minute per nearer stop passed.
 */
export const boardingExtraMin = (origins: { stopId: string; metres: number }[]): Map<string, number> =>
  new Map(
    origins.map(({ stopId, metres }) => [
      stopId,
      (FIRST_WALK_WEIGHT - 1) * walkMin(metres) + STOP_PASSED_MIN * origins.filter((o) => o.metres < metres).length,
    ]),
  );
