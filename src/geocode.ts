import type { LatLon } from './routing/geo';
import { PHOTON } from './privacy-hosts';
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

export const MANGALURU = { lat: [12.6, 13.2], lon: [74.7, 75.2] } as const;
const NEAR_MANGALURU = `${PHOTON}?lat=12.87&lon=74.88&bbox=${MANGALURU.lon[0]},${MANGALURU.lat[0]},${MANGALURU.lon[1]},${MANGALURU.lat[1]}&limit=8&q=`;

export async function searchOnline(query: string, signal?: AbortSignal): Promise<Found[]> {
  const res = await fetch(NEAR_MANGALURU + encodeURIComponent(query), { signal });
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
const IN_URL = [
  /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  /(?:@|[?&](?:q|ll|query|center|destination)=|\/(?:place|search)\/)(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
];
const DESTINATION = /[?&]destination=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/;
const WAYPOINT = /!1d(-?\d{1,3}\.\d+)!2d(-?\d{1,2}\.\d+)/g;
const DIRECTIONS = /\/maps\/dir\/([^?#]*)/;

function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

const point = (lat: number, lon: number): LatLon | undefined => (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : undefined);

function firstPoint(rules: RegExp[], text: string): LatLon | undefined {
  for (const re of rules) {
    const m = re.exec(text);
    const at = m ? point(+m[1], +m[2]) : undefined;
    if (at) return at;
  }
}

const inMangaluru = (at: LatLon) =>
  at.lat >= MANGALURU.lat[0] && at.lat <= MANGALURU.lat[1] && at.lon >= MANGALURU.lon[0] && at.lon <= MANGALURU.lon[1];

/** The last waypoint a directions URL carries as `!1d<lon>!2d<lat>`, when it lies in Mangaluru. */
function lastWaypoint(url: string): LatLon | undefined {
  const all = [...url.matchAll(WAYPOINT)];
  const last = all[all.length - 1];
  const at = last && point(+last[2], +last[1]);
  return at && inMangaluru(at) ? at : undefined;
}

/** A Google Maps directions URL's destination as written: '' when it has none or is My Location, undefined for other URLs. */
export function directionsTo(url: string): string | undefined {
  const m = DIRECTIONS.exec(url);
  if (!m) return undefined;
  const stops = m[1].replace(/\/$/, '').split('/');
  const end = stops.findIndex((s) => s.startsWith('@') || s.startsWith('data='));
  const names = stops.slice(0, end < 0 ? undefined : end);
  const to = decoded(names[names.length - 1] ?? '').trim();
  return /^my location$/i.test(to) ? '' : to;
}

/** The point in `lat,lon` text or a full Google Maps URL, read without the network; a directions URL's is its destination. */
export function parseLocation(text: string): LatLon | undefined {
  if (!/^\s*https?:\/\//.test(text)) return firstPoint([PLAIN], text);
  const url = decoded(text);
  const to = directionsTo(text);
  if (to === undefined) return firstPoint(IN_URL, url);
  return lastWaypoint(url) ?? firstPoint([PLAIN], to) ?? firstPoint([DESTINATION], url);
}

/** A Google Maps short link, which only its redirect turns into a point (GET /resolve on the worker). */
export const isShortLink = (text: string): boolean => /^https:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/\S+$/.test(text.trim());

/** The point a short link leads to or, for directions without one, the name its destination starts with. */
export async function resolveShortLink(link: string, workerUrl: string, signal?: AbortSignal): Promise<LatLon | { name: string }> {
  const res = await fetch(new URL(`/resolve?url=${encodeURIComponent(link.trim())}`, workerUrl).href, { signal });
  if (!res.ok) throw new Error(`resolve: ${res.status}`);
  const found = (await res.json()) as LatLon | { name: string };
  return 'name' in found ? { name: found.name.split(',')[0].trim() } : found;
}

export const pointText = (at: LatLon): string => `${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}`;

/** A place id that carries its own point and name, so `#/plan?to=place:<id>` works after a reload. */
export const spotId = (at: LatLon, name = ''): string => `@${at.lat.toFixed(5)},${at.lon.toFixed(5)}${name && `,${name}`}`;

/** The place a spot id stands for; an unnamed spot's name is empty, for the reader to label in their language. */
export function spotPlace(id: string): Place | undefined {
  const m = /^@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(.+))?$/.exec(id);
  return m ? { id, name: m[3] ?? '', lat: +m[1], lon: +m[2], nearStopIds: [] } : undefined;
}
