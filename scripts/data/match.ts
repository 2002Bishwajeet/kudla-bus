// Stop matching, name → coordinates (docs/SPEC.md → Data pipeline → Stop matching).
import { haversine } from '../../src/routing/geo';
import { normalise } from '../../src/routing/normalise';
import { busStopFilter, LANDMARK_AMENITIES, type SlimElement } from '../fetch-raw';
import { jaroWinkler } from './jaro-winkler';

export const FUZZY_MIN = 0.92;
/** Same-name OSM nodes closer than this are one stop (both sides of a road); farther apart they are flagged. */
export const SAME_STOP_M = 150;
const SAME_AREA_M = 1500;

export type Aliases = Record<string, string>;
export interface ManualStop {
  name: string;
  lat: number;
  lon: number;
  source: string;
  comment?: string;
  /** The pin is a verified bus stop or bus station, so the build never moves it (#76). */
  exact?: true;
}

export const TIERS = ['manual', 'MangaluruBus', 'bus stop', 'platform', 'junction/landmark', 'place', 'railway station', 'fuzzy stop', 'fuzzy place'] as const;
export type Tier = (typeof TIERS)[number];
const APPROX_TIERS: readonly Tier[] = ['junction/landmark', 'place', 'railway station', 'fuzzy place'];
export type Match =
  | { kind: 'matched'; tier: Tier; approx: boolean; lat: number; lon: number; elements: SlimElement[]; manual?: ManualStop }
  | { kind: 'ambiguous'; tier: Tier; elements: SlimElement[] }
  | { kind: 'unmatched' };

const joinInitials = (s: string) => s.replace(/(?<=(?:^| )[a-z]) (?=[a-z](?: |$))/g, '');
const FACILITY = /\b(market|circle|cross|junction|stand)\W*$/i;
const PLACE_TIERS: readonly Tier[] = ['place', 'fuzzy place'];
const SUFFIX = /(^| )(cross|market|bus)(?= |$)/g;
const bare = (key: string): string | undefined => {
  const b = key.replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
  return b && b !== key ? b : undefined;
};

/** normalise(), initials joined, then aliases.json, replacing whole words, longest alias first. */
export function makeKey(aliases: Aliases): (name: string) => string {
  const base = (s: string) => joinInitials(normalise(s));
  const pairs = Object.entries(aliases)
    .map(([from, to]) => [base(from), base(to)])
    .sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1));
  return (name) => {
    let s = ` ${base(name)} `;
    for (const [from, to] of pairs) s = s.split(` ${from} `).join(` ${to} `);
    return s.trim();
  };
}

const isPlace = (t: Record<string, string>) => !!t.place;
const isRailwayStation = (t: Record<string, string>) => t.railway === 'station';
/** Named landmarks: the non-stop features fetch-raw.ts asks Overpass for. */
export const isLandmark = (t: Record<string, string>) =>
  !!(t.tourism || t.shop || t.aeroway || t.leisure || t.historic) || isRailwayStation(t) || LANDMARK_AMENITIES.includes(t.amenity);

export const osmNames = (t: Record<string, string>) =>
  [t.name, t['name:en'], ...(t.alt_name ?? '').split(';')].map((n) => n?.trim()).filter((n): n is string => !!n);

interface Candidate {
  el: SlimElement;
  keys: string[];
}

export interface Matcher {
  key: (name: string) => string;
  /** Locate a key; `names` are its source spellings, and a place matches only if one of them names no facility. */
  match: (key: string, names?: string[]) => Match;
}

/** `mbus`: MangaluruBus bus stops, exact like a manual pin with `exact` (#83); an exact manual pin still wins. */
export function createMatcher(elements: SlimElement[], aliases: Aliases, manual: ManualStop[], mbus: ManualStop[] = []): Matcher {
  const key = makeKey(aliases);
  const byKey = (pins: ManualStop[]) => new Map(pins.map((m) => [key(m.name), m]));
  const [manualByKey, mbusByKey] = [byKey(manual), byKey(mbus)];
  const isBusOrPlatform = busStopFilter(elements);
  const isBusStop = (el: SlimElement) => el.tags.amenity === 'bus_station' || el.tags.highway === 'bus_stop';
  const isPlatform = (el: SlimElement) => !isBusStop(el) && isBusOrPlatform(el);
  const isStop = (el: SlimElement) => isBusStop(el) || isPlatform(el);
  const pool = (test: (el: SlimElement) => boolean): Candidate[] =>
    elements
      .filter((el) => el.lat !== undefined && el.lon !== undefined && test(el))
      .map((el) => ({ el, keys: Array.from(new Set(osmNames(el.tags).map(key))) }))
      .filter((c) => c.keys.length);
  const busStops = pool(isBusStop);
  const platforms = pool(isPlatform);
  const stops = [...busStops, ...platforms];
  const places = pool((el) => !isStop(el) && isPlace(el.tags));
  const marks = pool((el) => !isStop(el) && !isPlace(el.tags) && (!!el.tags.junction || isLandmark(el.tags)));
  const landmarks = marks.filter((c) => !isRailwayStation(c.el.tags));
  const stations = marks.filter((c) => isRailwayStation(c.el.tags));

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
  // although the Padil suburb matches exactly. Junctions and landmarks are exact only: Jaro-Winkler's prefix weight
  // lets "Kadri Market" match "Kadri Park". Railway stations come after places because a station is named after the
  // town it serves, and can be kilometres from it: Ullal station is 3 km from Ullal.
  const exactTiers: [Tier, Candidate[]][] = [
    ['bus stop', busStops],
    ['platform', platforms],
    ['junction/landmark', landmarks],
    ['place', places],
    ['railway station', stations],
  ];
  const fuzzyTiers: [Tier, Candidate[]][] = [
    ['fuzzy stop', stops],
    ['fuzzy place', places],
  ];
  const locate = (k: string, tiers: [Tier, Candidate[]][], search: typeof exact): Match | undefined => {
    for (const [tier, cands] of tiers) {
      const found = search(cands, k);
      if (!found.length) continue;
      const area = APPROX_TIERS.includes(tier);
      const pts = found as { lat: number; lon: number }[];
      const spread = Math.max(...pts.flatMap((p) => pts.map((q) => haversine(p, q))));
      if (spread > (area ? SAME_AREA_M : SAME_STOP_M)) return { kind: 'ambiguous', tier, elements: found };
      const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
      const lon = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
      return { kind: 'matched', tier, approx: area, lat, lon, elements: found };
    }
  };

  const pin = (m: ManualStop | undefined, tier: Tier, approx: boolean): Match | undefined =>
    m && { kind: 'matched', tier, approx, lat: m.lat, lon: m.lon, elements: [], manual: m };

  return {
    key,
    match(k, names = [k]) {
      const facility = names.every((n) => FACILITY.test(n));
      const allowed = (tiers: [Tier, Candidate[]][]) => (facility ? tiers.filter(([tier]) => !PLACE_TIERS.includes(tier)) : tiers);
      const b = bare(k);
      const notBare = (tiers: [Tier, Candidate[]][]) =>
        facility && b ? tiers.map(([tier, cands]): [Tier, Candidate[]] => [tier, cands.filter((c) => !c.keys.some((ck) => b.startsWith(ck)))]) : tiers;
      const m = manualByKey.get(k);
      return (
        pin(m?.exact && m, 'manual', false) ??
        pin(mbusByKey.get(k), 'MangaluruBus', false) ??
        pin(m, 'manual', false) ??
        locate(k, allowed(exactTiers), exact) ??
        (b ? pin(manualByKey.get(b), 'manual', true) : undefined) ??
        locate(k, notBare(allowed(fuzzyTiers)), fuzzy) ?? { kind: 'unmatched' }
      );
    },
  };
}
