// Stop matching, name → coordinates (docs/SPEC.md → Data pipeline → Stop matching).
import { haversine } from '../../src/routing/geo';
import { normalise } from '../../src/routing/normalise';
import { LANDMARK_AMENITIES, type SlimElement } from '../fetch-raw';
import { jaroWinkler } from './jaro-winkler';

export const FUZZY_MIN = 0.92;
/** Same-name OSM nodes closer than this are one stop (both sides of a road); farther apart they are flagged. */
export const SAME_STOP_M = 150;

export type Aliases = Record<string, string>;
export interface ManualStop {
  name: string;
  lat: number;
  lon: number;
  comment?: string;
}

export type Tier = 'manual' | 'exact stop' | 'exact place' | 'exact landmark' | 'fuzzy stop' | 'fuzzy place';
export type Match =
  | { kind: 'matched'; tier: Tier; lat: number; lon: number; elements: SlimElement[]; manual?: ManualStop }
  | { kind: 'ambiguous'; tier: Tier; elements: SlimElement[] }
  | { kind: 'unmatched' };

/** normalise() then aliases.json, replacing whole words, longest alias first. */
export function makeKey(aliases: Aliases): (name: string) => string {
  const pairs = Object.entries(aliases)
    .map(([from, to]) => [normalise(from), normalise(to)])
    .sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1));
  return (name) => {
    let s = ` ${normalise(name)} `;
    for (const [from, to] of pairs) s = s.split(` ${from} `).join(` ${to} `);
    return s.trim();
  };
}

/** Bus stops proper. A platform counts only with bus=yes: untagged ones here are railway platforms named after the town. */
const isStop = (t: Record<string, string>) =>
  t.highway === 'bus_stop' || t.amenity === 'bus_station' || (t.public_transport === 'platform' && t.bus === 'yes');
const isPlace = (t: Record<string, string>) => !!t.place;
/** Named landmarks: the non-stop features fetch-raw.ts asks Overpass for. */
export const isLandmark = (t: Record<string, string>) =>
  !!(t.tourism || t.shop || t.aeroway || t.leisure || t.historic) || t.railway === 'station' || LANDMARK_AMENITIES.includes(t.amenity);

const osmNames = (t: Record<string, string>) =>
  [t.name, t['name:en'], ...(t.alt_name ?? '').split(';')].map((n) => n?.trim()).filter((n): n is string => !!n);

interface Candidate {
  el: SlimElement;
  keys: string[];
}

export interface Matcher {
  key: (name: string) => string;
  match: (key: string) => Match;
}

export function createMatcher(elements: SlimElement[], aliases: Aliases, manual: ManualStop[]): Matcher {
  const key = makeKey(aliases);
  const manualByKey = new Map(manual.map((m) => [key(m.name), m]));
  const pool = (test: (t: Record<string, string>) => boolean): Candidate[] =>
    elements
      .filter((el) => el.lat !== undefined && el.lon !== undefined && test(el.tags))
      .map((el) => ({ el, keys: Array.from(new Set(osmNames(el.tags).map(key))) }))
      .filter((c) => c.keys.length);
  const stops = pool(isStop);
  const places = pool((t) => !isStop(t) && isPlace(t));
  const landmarks = pool((t) => !isStop(t) && !isPlace(t) && isLandmark(t));

  const exact = (cands: Candidate[], k: string) => cands.filter((c) => c.keys.includes(k)).map((c) => c.el);
  const fuzzy = (cands: Candidate[], k: string) => {
    let best = FUZZY_MIN;
    let found: SlimElement[] = [];
    for (const c of cands) {
      const score = Math.max(...c.keys.map((ck) => jaroWinkler(k, ck)));
      if (score > best) [best, found] = [score, [c.el]];
      else if (score === best) found.push(c.el);
    }
    return found;
  };
  // Every exact tier runs before any fuzzy one: fuzzy-on-stops first would send "Padil" to the "Padi" stop 12 km away
  // although the Padil suburb matches exactly. Landmarks are exact only: Jaro-Winkler's prefix weight lets
  // "Kadri Market" match "Kadri Park" and "Adyar Padav" match "Adyar Plaza".
  const tiers: [Tier, (k: string) => SlimElement[]][] = [
    ['exact stop', (k) => exact(stops, k)],
    ['exact place', (k) => exact(places, k)],
    ['exact landmark', (k) => exact(landmarks, k)],
    ['fuzzy stop', (k) => fuzzy(stops, k)],
    ['fuzzy place', (k) => fuzzy(places, k)],
  ];

  return {
    key,
    match(k) {
      const m = manualByKey.get(k);
      if (m) return { kind: 'matched', tier: 'manual', lat: m.lat, lon: m.lon, elements: [], manual: m };
      for (const [tier, find] of tiers) {
        const found = find(k);
        if (!found.length) continue;
        const pts = found as { lat: number; lon: number }[];
        const spread = Math.max(...pts.flatMap((a) => pts.map((b) => haversine(a, b))));
        if (spread > SAME_STOP_M) return { kind: 'ambiguous', tier, elements: found };
        const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
        const lon = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
        return { kind: 'matched', tier, lat, lon, elements: found };
      }
      return { kind: 'unmatched' };
    },
  };
}
