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
const AREA_OPACITY = 0.12;

export const approximate = (me?: Fix): boolean => (me?.accuracy ?? 0) > HALO_MAX_METRES;

function circle({ lat, lon }: LatLon, metres: number, properties = {}) {
  const dLat = metres / METRES_PER_DEGREE;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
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

const stopFeatures = (stops: Stop[]) => [
  ...stops.filter((s) => s.approx).map((s) => circle(s, AREA_METRES, { id: s.id, approx: true })),
  ...stops.map((s) => point(s, { id: s.id, name: s.name.en, ...(s.approx && { approx: true }) })),
];

export const nextData = (next?: Stop) => ({
  type: 'FeatureCollection' as const,
  features: next ? stopFeatures([next]) : [],
});

export const BEAM = 'beam';
export const AREA_LAYERS = ['answer-areas', 'next-area'];
export const TAP_LAYERS = [...AREA_LAYERS, 'answer-along', 'answer-stops', 'next-stop', 'answer-names', 'next-name'];

/** The approximate stop a tap opens: the topmost stop drawn under it, unless that is an exact stop's pin or name. */
export const tappedStopId = (hits: { properties: { id?: string; approx?: boolean } }[]): string | undefined =>
  hits[0]?.properties.approx ? hits[0].properties.id : undefined;
const POLYGON: FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
const PIN: FilterSpecification = ['!', ['has', 'approx']];

export function withAnswer(style: Style, answer: MapAnswer, me: Fix | undefined, ink: Ink): Style {
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const names = (id: string, source: string): Layer => ({
    id,
    type: 'symbol',
    source,
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 14, 'text-anchor': 'top', 'text-offset': [0, 0.8] },
    paint: { 'text-color': ink.text, 'text-halo-color': ink.surface, 'text-halo-width': 2 },
  });
  const area = (id: string, source: string): Layer => ({
    id,
    type: 'fill',
    source,
    filter: POLYGON,
    paint: { 'fill-color': ink.text, 'fill-opacity': AREA_OPACITY },
  });
  const layers: Layer[] = [
    area('answer-areas', 'answer-stops'),
    area('next-area', 'next'),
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
    names('answer-names', 'answer-stops'),
    names('next-name', 'next'),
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
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 8, 'circle-color': ink.brand, 'circle-stroke-color': ink.text, 'circle-stroke-width': 3 },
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
      next: { type: 'geojson', data: nextData() },
      me: { type: 'geojson', data: meData(me) },
    },
    layers: [...style.layers, ...layers],
  };
}

type Bounds = [[number, number], [number, number]];

export function frame(answer: MapAnswer, me?: LatLon): Bounds {
  const near = me && answer.stops.some((s) => walkMetres(me, s) <= NEARBY_RADIUS);
  return bounds([...answer.lines.flat(), ...answer.stops, ...(near ? [me] : [])]);
}

export function bounds(points: LatLon[]): Bounds {
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}
