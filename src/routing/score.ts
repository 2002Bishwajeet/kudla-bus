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
