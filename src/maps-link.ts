import type { LatLon } from './routing/geo';

export type MapsMode = 'directions' | 'place';

const MAPS = 'https://www.google.com/maps';

/** Google Maps URL for a stop, by coordinates only (names are ambiguous). Null when the stop has none. */
export function mapsLink(stop: LatLon | undefined, mode: MapsMode): string | null {
  if (!stop || !Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) return null;
  const at = `${stop.lat.toFixed(6)},${stop.lon.toFixed(6)}`;
  return mode === 'directions'
    ? `${MAPS}/dir/?api=1&destination=${at}&travelmode=walking`
    : `${MAPS}/search/?api=1&query=${at}`;
}
