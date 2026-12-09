// Every named OSM place near a stop, for search beyond the landmarks in network.json (#203).
import { haversine, type LatLon } from '../../src/routing/geo';
import { normalise } from '../../src/routing/normalise';
import type { NamedPlace, Network, PlacesFile } from '../../src/types';
import { PLACE_KEYS, type SlimElement } from '../fetch-raw';
import { SAME_STOP_M } from './match';
import { byText, nearStopIds, round5 } from './merge';

/** The first place key it has, as words: "restaurant", "place of worship"; the key itself for "yes". */
export function kindOf(tags: Record<string, string>): string {
  const key = PLACE_KEYS.find((k) => tags[k])!;
  return (tags[key] === 'yes' ? key : tags[key]).replace(/_/g, ' ');
}

const onlyBuilding = (tags: Record<string, string>) => !PLACE_KEYS.some((k) => k !== 'building' && tags[k]);

/**
 * Places with a stop within 800 m, nearest stops first like network.json's places. Skips one that shares its name with
 * a stop, a network place or an earlier place within 150 m; a tagged feature goes before a bare building.
 */
export function buildPlaces(elements: SlimElement[], network: Pick<Network, 'stops' | 'places'>, version: string): PlacesFile {
  const taken: { key: string; at: LatLon }[] = [...network.stops.map((s) => ({ key: normalise(s.name.en), at: s })), ...network.places.map((p) => ({ key: normalise(p.name), at: p }))];
  const places: NamedPlace[] = [];
  const candidates = elements
    .filter((e) => e.lat !== undefined && e.lon !== undefined)
    .sort((a, b) => +onlyBuilding(a.tags) - +onlyBuilding(b.tags) || byText(a.tags.name, b.tags.name) || a.lat! - b.lat! || a.lon! - b.lon!);
  for (const e of candidates) {
    const p = { lat: e.lat!, lon: e.lon! };
    const name = e.tags['name:en'] ?? e.tags.name;
    const key = normalise(name);
    const near = nearStopIds(p, network.stops);
    if (!near.length || taken.some((t) => t.key === key && haversine(p, t.at) <= SAME_STOP_M)) continue;
    const { 'name:kn': kn, 'name:hi': hi } = e.tags;
    places.push({
      id: `${e.type[0]}${e.id}`,
      name,
      kind: kindOf(e.tags),
      lat: round5(p.lat),
      lon: round5(p.lon),
      nearStopIds: near,
      ...(kn && kn !== name && { kn }),
      ...(hi && hi !== name && { hi }),
    });
    taken.push({ key, at: p });
  }
  return { version, places };
}
