import type { FilterSpecification, MapOptions } from 'maplibre-gl';
import { NEARBY_RADIUS, type Fix } from '../location';
import { walkMetres, type LatLon } from '../routing/geo';
import type { Stop } from '../types';
import type { MapAnswer } from './answer';

export type Style = Exclude<MapOptions['style'], string | undefined>;
type Layer = Style['layers'][number];

interface Ink {
  text: string;
  brand: string;
  surface: string;
  alert: string;
  onAlert: string;
}

/** The extract ends west of the coast, so what lies beyond its tiles is drawn as sea, not as a grey strip. */
function seaBeyondTiles(layers: Layer[]): Layer[] {
  const sea = layers.find((l) => l.id === 'water')?.paint?.['fill-color' as never];
  return layers.map((l) => (l.type === 'background' && sea ? { ...l, paint: { ...l.paint, 'background-color': sea } } : l));
}

export function resolveStyle(style: Style, dir: string): Style {
  const { url } = style.sources.protomaps as { url: string };
  return {
    ...style,
    layers: seaBeyondTiles(style.layers),
    glyphs: dir + style.glyphs,
    sprite: dir + (style.sprite as string),
    sources: { protomaps: { type: 'vector', url: url.replace('pmtiles://', `pmtiles://${dir}`) } },
  };
}

const lonLat = (p: LatLon): [number, number] => [p.lon, p.lat];

const point = (p: LatLon, properties = {}) => ({
  type: 'Feature' as const,
  geometry: { type: 'Point' as const, coordinates: lonLat(p) },
  properties,
});

const HALO_MAX_METRES = 500;
const METRES_PER_DEGREE = 111_195;
const CIRCLE_STEPS = 64;
export const AREA_METRES = 250;
const AREA_OPACITY = 0.06;
const AREA_OPACITY_DARK = 0.08;

export const approximate = (me?: Fix): boolean => (me?.accuracy ?? 0) > HALO_MAX_METRES;

function span(lat: number, metres: number) {
  const dLat = metres / METRES_PER_DEGREE;
  return { dLat, dLon: dLat / Math.cos((lat * Math.PI) / 180) };
}

function circle({ lat, lon }: LatLon, metres: number, properties = {}) {
  const { dLat, dLon } = span(lat, metres);
  const ring = Array.from({ length: CIRCLE_STEPS + 1 }, (_, i) => {
    const a = (2 * Math.PI * (i % CIRCLE_STEPS)) / CIRCLE_STEPS;
    return [lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)];
  });
  return { type: 'Feature' as const, geometry: { type: 'Polygon' as const, coordinates: [ring] }, properties };
}

const line = (points: LatLon[]) => ({
  type: 'Feature' as const,
  geometry: { type: 'LineString' as const, coordinates: points.map(lonLat) },
  properties: {},
});

export const meData = (me?: Fix, heading?: number, walkTo?: LatLon) => ({
  type: 'FeatureCollection' as const,
  features: me
    ? [
        ...(walkTo ? [line([me, walkTo])] : []),
        ...(me.accuracy && !approximate(me) ? [circle(me, me.accuracy)] : []),
        point(me, heading === undefined ? {} : { heading }),
      ]
    : [],
});

const stopPoint = (s: Stop, extra = {}) => point(s, { id: s.id, name: s.name.en, ...(s.approx && { approx: true }), ...extra });

const stopFeatures = (stops: Stop[]) => [
  ...stops.filter((s) => s.approx).map((s) => circle(s, AREA_METRES, { id: s.id, approx: true })),
  ...stops.map((s) => stopPoint(s)),
];

export const stopData = (stop?: Stop) => ({
  type: 'FeatureCollection' as const,
  features: stop ? stopFeatures([stop]) : [],
});

export const exitData = (exit?: Stop, soon?: boolean) => ({
  type: 'FeatureCollection' as const,
  features: exit ? [stopPoint(exit, soon && { soon: true })] : [],
});

const without = (...ids: (string | undefined)[]): FilterSpecification | null => {
  const hidden = ids.filter((id) => id !== undefined);
  return hidden.length ? ['!', ['in', ['get', 'id'], ['literal', hidden]]] : null;
};

/** Each stop is named once: the exit's name outranks the next stop's, which outranks the plain answer name; a lit stop's name outranks the answer name. */
export const nameFilters = (next?: string, exit?: string, lit?: string) => ({ 'answer-names': without(next, exit, lit), 'next-name': without(exit) });

export const BEAM = 'beam';
/** An invisible stand-in for my dot that stop names collide with, since a circle layer takes no part in label placement. */
export const ME_SPACE = 'me-space';
const ME_RADIUS = 8;
const ME_STROKE = 3;
export const ME_PX = 2 * (ME_RADIUS + ME_STROKE);
export const AREA_LAYERS = ['answer-areas', 'next-area'];
export const TAP_LAYERS = [...AREA_LAYERS, 'answer-along', 'answer-stops', 'next-stop', 'exit-stop', 'lit-stop', 'answer-names', 'next-name', 'exit-name', 'lit-name'];

/** The approximate stop a tap opens: the topmost stop drawn under it, unless that is an exact stop's pin or name. */
export const tappedStopId = (hits: { properties: { id?: string; approx?: boolean } }[]): string | undefined =>
  hits[0]?.properties.approx ? hits[0].properties.id : undefined;
/** The stop a click picks on a map of stops to choose from: the topmost stop drawn under it, pin, area or name alike. */
export const pickedStopId = (hits: { properties: { id?: string } }[]): string | undefined => hits[0]?.properties.id;
const POLYGON: FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
const PIN: FilterSpecification = ['!', ['has', 'approx']];
const POINT: FilterSpecification = ['==', ['geometry-type'], 'Point'];
const APPROX_PIN: FilterSpecification = ['all', ['has', 'approx'], POINT];

export function withAnswer(style: Style, answer: MapAnswer, me: Fix | undefined, ink: Ink, dark = false): Style {
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const names = (id: string, source: string, size = 14, always = false): Layer => ({
    id,
    type: 'symbol',
    source,
    layout: {
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Medium'],
      'text-size': size,
      'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
      'text-radial-offset': 0.9,
      ...(always && { 'text-allow-overlap': true }),
    },
    paint: { 'text-color': ink.text, 'text-halo-color': ink.surface, 'text-halo-width': 2 },
  });
  const area = (id: string, source: string): Layer => ({
    id,
    type: 'fill',
    source,
    filter: POLYGON,
    paint: { 'fill-color': ink.text, 'fill-opacity': dark ? AREA_OPACITY_DARK : AREA_OPACITY },
  });
  const edge = (id: string, source: string, full = false): Layer => ({
    id,
    type: 'line',
    source,
    filter: POLYGON,
    paint: full
      ? { 'line-color': ink.text, 'line-width': 2, 'line-dasharray': [2, 2] }
      : { 'line-color': ink.text, 'line-width': 1, 'line-dasharray': [4, 3], 'line-opacity': 0.5 },
  });
  const ring = (id: string, source: string): Layer => ({
    id,
    type: 'circle',
    source,
    filter: APPROX_PIN,
    paint: { 'circle-radius': 6, 'circle-opacity': 0, 'circle-stroke-color': ink.text, 'circle-stroke-width': 2 },
  });
  const layers: Layer[] = [
    area('answer-areas', 'answer-stops'),
    area('next-area', 'next'),
    edge('answer-edges', 'answer-stops'),
    edge('next-edge', 'next'),
    edge('lit-edge', 'lit', true),
    { id: 'answer-casing', type: 'line', source: 'answer-lines', layout: round, paint: { 'line-color': ink.text, 'line-width': 8 } },
    { id: 'answer-line', type: 'line', source: 'answer-lines', layout: round, paint: { 'line-color': ink.brand, 'line-width': 4 } },
    {
      id: 'me-walk',
      type: 'line',
      source: 'me',
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: round,
      paint: { 'line-color': ink.text, 'line-width': 4, 'line-dasharray': [0, 2] },
    },
    {
      id: 'answer-along',
      type: 'circle',
      source: 'answer-along',
      paint: { 'circle-radius': 3, 'circle-color': ink.surface, 'circle-stroke-color': ink.text, 'circle-stroke-width': 2 },
    },
    {
      id: 'answer-stops',
      type: 'circle',
      source: 'answer-stops',
      filter: PIN,
      paint: { 'circle-radius': 6, 'circle-color': ink.surface, 'circle-stroke-color': ink.text, 'circle-stroke-width': 3 },
    },
    {
      id: 'next-stop',
      type: 'circle',
      source: 'next',
      filter: PIN,
      paint: { 'circle-radius': 6, 'circle-color': ink.text, 'circle-stroke-color': ink.surface, 'circle-stroke-width': 2 },
    },
    ring('answer-rings', 'answer-stops'),
    ring('next-ring', 'next'),
    {
      id: 'exit-ring',
      type: 'circle',
      source: 'exit',
      filter: ['has', 'soon'],
      paint: { 'circle-radius': 14, 'circle-opacity': 0, 'circle-stroke-color': dark ? ink.onAlert : ink.alert, 'circle-stroke-width': 3 },
    },
    {
      id: 'exit-stop',
      type: 'circle',
      source: 'exit',
      paint: { 'circle-radius': 9, 'circle-color': ink.text, 'circle-stroke-color': ink.brand, 'circle-stroke-width': 4 },
    },
    {
      id: 'lit-stop',
      type: 'circle',
      source: 'lit',
      filter: POINT,
      paint: { 'circle-radius': 9, 'circle-color': ink.text, 'circle-stroke-color': ink.surface, 'circle-stroke-width': 3 },
    },
    names('answer-names', 'answer-stops'),
    names('next-name', 'next'),
    names('exit-name', 'exit', 16),
    names('lit-name', 'lit', 16, true),
    {
      id: 'me-space',
      type: 'symbol',
      source: 'me',
      filter: POINT,
      layout: { 'icon-image': ME_SPACE, 'icon-allow-overlap': true },
    },
    {
      id: 'me-halo',
      type: 'fill',
      source: 'me',
      filter: POLYGON,
      paint: { 'fill-color': ink.brand, 'fill-opacity': 0.3 },
    },
    {
      id: 'me-beam',
      type: 'symbol',
      source: 'me',
      filter: ['has', 'heading'],
      layout: {
        'icon-image': BEAM,
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'me',
      type: 'circle',
      source: 'me',
      filter: POINT,
      paint: { 'circle-radius': ME_RADIUS, 'circle-color': ink.brand, 'circle-stroke-color': ink.text, 'circle-stroke-width': ME_STROKE },
    },
  ];
  return {
    ...style,
    sources: {
      ...style.sources,
      'answer-lines': {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: answer.lines.map((l) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: l.map(lonLat) }, properties: {} })),
        },
      },
      'answer-along': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: (answer.along || []).filter((s) => !s.approx).map((s) => point(s)) },
      },
      'answer-stops': { type: 'geojson', data: { type: 'FeatureCollection', features: stopFeatures(answer.stops) } },
      next: { type: 'geojson', data: stopData() },
      exit: { type: 'geojson', data: exitData() },
      lit: { type: 'geojson', data: stopData() },
      me: { type: 'geojson', data: meData(me) },
    },
    layers: [...style.layers, ...layers],
  };
}

type Bounds = [[number, number], [number, number]];

const CITY_CENTRE: LatLon[] = [
  { lat: 12.84, lon: 74.82 },
  { lat: 12.92, lon: 74.9 },
];

function reach(s: Stop): LatLon[] {
  if (!s.approx) return [s];
  const { dLat, dLon } = span(s.lat, AREA_METRES);
  return [
    { lat: s.lat - dLat, lon: s.lon - dLon },
    { lat: s.lat + dLat, lon: s.lon + dLon },
  ];
}

/** The answer with the whole area of each approximate stop, and me when I am near one of its stops; an empty answer frames the city centre. */
export function frame(answer: MapAnswer, me?: LatLon): Bounds {
  const near = me && answer.stops.some((s) => walkMetres(me, s) <= NEARBY_RADIUS);
  const points = [...answer.lines.flat(), ...answer.stops.flatMap(reach), ...(near ? [me] : [])];
  return bounds(points.length ? points : CITY_CENTRE);
}

export function bounds(points: LatLon[]): Bounds {
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}
