// Places beyond the offline index (issue 204): OpenStreetMap search through Photon, and locations pasted as
// coordinates or Google Maps links. Shared with the worker's GET /resolve, so it imports nothing at runtime.
import type { LatLon } from './routing/geo';
import type { Place } from './types';

/** A place found online: its OSM name and a short street, area and city line. */
export interface Found extends LatLon {
  name: string;
  detail?: string;
}

interface PhotonFeature {
  geometry: { coordinates: [lon: number, lat: number] };
  properties: Partial<Record<'name' | 'housenumber' | 'street' | 'district' | 'locality' | 'city', string>>;
}

const PHOTON = 'https://photon.komoot.io/api/?lat=12.87&lon=74.88&bbox=74.7,12.6,75.2,13.2&limit=8&q=';

export async function searchOnline(query: string, signal?: AbortSignal): Promise<Found[]> {
  const res = await fetch(PHOTON + encodeURIComponent(query), { signal });
  if (!res.ok) throw new Error(`photon: ${res.status}`);
  const { features } = (await res.json()) as { features: PhotonFeature[] };
  return features.flatMap(
    ({
      geometry: {
        coordinates: [lon, lat],
      },
      properties: p,
    }) => {
      const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ');
      const detail = [p.name && p.street, p.district || p.locality, p.city].filter(Boolean).join(', ');
      return name ? [{ name, lat, lon, ...(detail && { detail }) }] : [];
    },
  );
}

const PLAIN = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;
/** A place page's pin (`!3d…!4d…`), then the map centre (`@lat,lon`), a query (`q=`, `ll=`…) or a search path. */
const IN_URL = [
  /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  /(?:@|[?&](?:q|ll|query|center|destination)=|\/(?:place|search)\/)(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
];

function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

/** The point in `lat,lon` text or a full Google Maps URL, read without the network. */
export function parseLocation(text: string): LatLon | undefined {
  const url = decoded(text);
  for (const re of /^\s*https?:\/\//.test(text) ? IN_URL : [PLAIN]) {
    const m = re.exec(url);
    const [lat, lon] = m ? [+m[1], +m[2]] : [NaN, NaN];
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
  }
}

/** A Google Maps short link, which only its redirect turns into a point (GET /resolve on the worker). */
export const isShortLink = (text: string): boolean => /^https:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/\S+$/.test(text.trim());

export async function resolveShortLink(link: string, workerUrl: string, signal?: AbortSignal): Promise<LatLon> {
  const res = await fetch(new URL(`/resolve?url=${encodeURIComponent(link.trim())}`, workerUrl).href, { signal });
  if (!res.ok) throw new Error(`resolve: ${res.status}`);
  return (await res.json()) as LatLon;
}

/** A place id that carries its own point and name, so `#/plan?to=place:<id>` works after a reload. */
export const spotId = (at: LatLon, name = ''): string => `@${at.lat.toFixed(5)},${at.lon.toFixed(5)}${name && `,${name}`}`;

export function spotPlace(id: string, unnamed = ''): Place | undefined {
  const m = /^@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(.+))?$/.exec(id);
  return m ? { id, name: m[3] || unnamed, lat: +m[1], lon: +m[2], nearStopIds: [] } : undefined;
}
