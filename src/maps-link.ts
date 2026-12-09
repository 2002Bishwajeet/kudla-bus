import type { LatLon } from './routing/geo';
import { GOOGLE_MAPS as MAPS } from './privacy-hosts';
import type { Stop } from './types';

export type MapsMode = 'directions' | 'place';

type Spot = LatLon & Partial<Pick<Stop, 'name' | 'approx'>>;

const at = (spot: Spot) =>
  spot.approx && spot.name
    ? encodeURIComponent(`${spot.name.en} bus stop Mangaluru`).replace(/%20/g, '+')
    : `${spot.lat.toFixed(6)},${spot.lon.toFixed(6)}`;

/**
 * Google Maps URL for a stop. A stop on a known bus stop goes by coordinates (names are ambiguous); an approximate one
 * by a search for "<name> bus stop Mangaluru", so Google finds its own stop (#76). Directions start at `origin` when
 * given, else at the phone's position. Null when the stop has no coordinates.
 */
export function mapsLink(stop: Spot | undefined, mode: MapsMode, origin?: Spot): string | null {
  if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) return null;
  if (mode === 'place') return `${MAPS}/search/?api=1&query=${at(stop)}`;
  const from = origin ? `origin=${at(origin)}&` : '';
  return `${MAPS}/dir/?api=1&${from}destination=${at(stop)}&travelmode=walking`;
}
