import type { GeoJSONSource, MapOptions } from 'maplibre-gl';
import { NEARBY_RADIUS } from '../location';
import { walkMetres, type LatLon } from '../routing/geo';
import type { MapAnswer } from './answer';

export type Style = Exclude<MapOptions['style'], string | undefined>;
type Layer = Style['layers'][number];
type GeoJSON = Parameters<GeoJSONSource['setData']>[0];

interface Ink {
  text: string;
  brand: string;
  surface: string;
}

/** public/map/style-*.json use URLs relative to themselves; MapLibre needs absolute ones. */
export function resolveStyle(style: Style, dir: string): Style {
  const { url } = style.sources.protomaps as { url: string };
  return {
    ...style,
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

export const meData = (me?: LatLon): GeoJSON => ({ type: 'FeatureCollection', features: me ? [point(me)] : [] });

export function withAnswer(style: Style, answer: MapAnswer, me: LatLon | undefined, ink: Ink): Style {
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const layers: Layer[] = [
    { id: 'answer-casing', type: 'line', source: 'answer-lines', layout: round, paint: { 'line-color': ink.text, 'line-width': 8 } },
    { id: 'answer-line', type: 'line', source: 'answer-lines', layout: round, paint: { 'line-color': ink.brand, 'line-width': 4 } },
    {
      id: 'answer-stops',
      type: 'circle',
      source: 'answer-stops',
      paint: { 'circle-radius': 6, 'circle-color': ink.surface, 'circle-stroke-color': ink.text, 'circle-stroke-width': 3 },
    },
    {
      id: 'answer-names',
      type: 'symbol',
      source: 'answer-stops',
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 14, 'text-anchor': 'top', 'text-offset': [0, 0.8] },
      paint: { 'text-color': ink.text, 'text-halo-color': ink.surface, 'text-halo-width': 2 },
    },
    {
      id: 'me',
      type: 'circle',
      source: 'me',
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
      'answer-stops': {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: answer.stops.map((s) => point(s, { name: s.name.en })) },
      },
      me: { type: 'geojson', data: meData(me) },
    },
    layers: [...style.layers, ...layers],
  };
}

/** South-west and north-east corners of the answer, and of me too when I am near one of its stops. */
export function frame(answer: MapAnswer, me?: LatLon): [[number, number], [number, number]] {
  const near = me && answer.stops.some((s) => walkMetres(me, s) <= NEARBY_RADIUS);
  const points: LatLon[] = [...answer.lines.flat(), ...answer.stops, ...(near ? [me] : [])];
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}
