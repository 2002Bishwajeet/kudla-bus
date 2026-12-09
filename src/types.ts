// Shape of public/data/network.json (docs/SPEC.md → "Output schema"). Shared by the data build, the routing worker and the UI.

export type Operator = 'private' | 'ksrtc';
export type Lang = 'en' | 'kn' | 'hi';

export interface Stop {
  id: string; // stable slug, e.g. "urwa-store"
  name: { en: string; kn?: string; hi?: string };
  lat: number;
  lon: number;
  aliases: string[];
  /** Still at the area or landmark it is named after, not on a known bus stop (#76). */
  approx?: true;
  /** Where buses stop when that differs by direction or route, from data/manual/boarding.json (docs/SPEC.md → Boarding points). */
  points?: BoardingPoint[];
}

export interface BoardingPoint {
  lat: number;
  lon: number;
  routes?: string[];
  /** The next stop's id in the direction of travel. */
  toward?: string;
  source: string;
}

export interface Departures {
  fromStopId: string;
  times: string[]; // "06:40", local time, sorted
  days: 'daily' | 'weekdays' | 'sundays';
  source: string;
  checked: string; // ISO date verified
}

export interface Route {
  id: string;
  number: string; // current number, e.g. "37A"
  numberConfidence: 'current' | 'old';
  operator: Operator;
  from: string; // stop id
  to: string; // stop id
  stopIds: string[]; // ordered
  /** Stop names the sources list but nothing locates, each run after stopIds[after] (-1: before the first). Display only (#62). */
  missing?: { after: number; names: string[] }[];
  headwayMin?: number; // absent when irregular
  headwayText: string; // as published: "Every 30 mins", "Irregular"
  departures?: Departures[];
  oneWay: boolean;
  shape?: string; // encoded polyline, optional
}

export interface Fare {
  operator: Operator;
  minimumInr: number;
  stages?: { upToStops: number; inr: number }[];
  studentDiscountPct?: number;
  studentNote: string;
  source: string;
  checked: string;
}

export interface Place {
  id: string; // slug of its name, e.g. "kadri-park"
  name: string;
  lat: number;
  lon: number;
  nearStopIds: string[];
  /** What it is, e.g. "restaurant"; only places from places.json have one. */
  kind?: string;
}

/** A named OSM feature from public/data/places.json: a restaurant, shop, hospital… */
export interface NamedPlace extends Place {
  kind: string;
  kn?: string;
  hi?: string;
}

export interface PlacesFile {
  version: string;
  places: NamedPlace[];
}

/** Prebuilt by scripts/build-data.ts; consumed by src/routing/search.ts. Shape owned by search.ts. */
export type SearchIndex = import('./routing/search').SearchIndex;
type SearchKind = import('./routing/search').SearchKind;

export interface Network {
  version: string; // e.g. "2026-12-08"
  sources: { name: string; url: string; licence: string; fetched: string }[];
  stops: Stop[];
  routes: Route[];
  fares: Fare[];
  places: Place[];
  /** Ids a data refresh changed, old → current, from data/manual/id-history.json: old links, pins and recents still open (#97). */
  moved: Record<SearchKind, Record<string, string>>;
  searchIndex: SearchIndex;
}
