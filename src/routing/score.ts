// Trip score in rough minutes, lower is better (spec → Routing, step 5).

export const STOP_MIN = 2.5;
export const CHANGE_MIN = 10;

export const walkMin = (metres: number): number => metres / 75;

/** Riding: stops × 2.5, plus the wait: half the headway, or 20 when irregular or unknown. */
export const rideMin = (stops: number, headwayMin?: number): number => stops * STOP_MIN + (headwayMin ? headwayMin / 2 : 20);

export function scoreTrip(walkMetres: number, rides: { stops: number; headwayMin?: number }[]): number {
  let min = walkMin(walkMetres) + CHANGE_MIN * (rides.length - 1);
  for (const r of rides) min += rideMin(r.stops, r.headwayMin);
  return min;
}
