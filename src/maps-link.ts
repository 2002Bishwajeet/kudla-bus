import type { LatLon } from './routing/geo';
import type { Stop } from './types';

export type MapsMode = 'directions' | 'place';

const MAPS = 'https://www.google.com/maps';

/**
 * Google Maps URL for a stop. A stop on a known bus stop goes by coordinates (names are ambiguous); an approximate one
 * by a search for "<name> bus stop Mangaluru", so Google finds its own stop (#76). Null when the stop has none.
 */
export function mapsLink(stop: (LatLon & Partial<Pick<Stop, 'name' | 'approx'>>) | undefined, mode: MapsMode): string | null {
  if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) return null;
  const at =
    stop.approx && stop.name
      ? encodeURIComponent(`${stop.name.en} bus stop Mangaluru`).replace(/%20/g, '+')
      : `${stop.lat.toFixed(6)},${stop.lon.toFixed(6)}`;
  return mode === 'directions'
    ? `${MAPS}/dir/?api=1&destination=${at}&travelmode=walking`
    : `${MAPS}/search/?api=1&query=${at}`;
}
