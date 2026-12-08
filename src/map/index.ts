// The map chunk (docs/SPEC.md → Hard constraints): reached only through import() from ShowMap.
import { addProtocol, MapLibreMap, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Protocol } from 'pmtiles';
import type { LatLon } from '../routing/geo';
import type { MapAnswer } from './answer';
import { frame, meData, resolveStyle, withAnswer, type Style } from './style';

// MapLibre looks for its worker next to its own module, which no longer exists once bundled.
setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

const MAP_DIR = new URL(`${import.meta.env.BASE_URL}map/`, location.href).href;

export interface MapView {
  /** Resolves once the first complete frame is drawn. */
  loaded: Promise<unknown>;
  locate(me?: LatLon): void;
  remove(): void;
}

const theme = () =>
  document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export async function mapView(el: HTMLElement, answer: MapAnswer, me: LatLon | undefined, attribution: string[]): Promise<MapView> {
  const res = await fetch(`${MAP_DIR}style-${theme()}.json`);
  const css = getComputedStyle(el);
  const ink = (token: string) => css.getPropertyValue(token).trim();
  const map = new MapLibreMap({
    container: el,
    style: withAnswer(resolveStyle((await res.json()) as Style, MAP_DIR), answer, me, {
      text: ink('--text'),
      brand: ink('--brand'),
      surface: ink('--surface'),
    }),
    bounds: frame(answer, me),
    fitBoundsOptions: { padding: 48, maxZoom: 16 },
    attributionControl: { compact: true, customAttribution: attribution },
  });
  return {
    loaded: map.once('load'),
    locate: (p) => map.getSource<GeoJSONSource>('me')?.setData(meData(p)),
    remove: () => map.remove(),
  };
}
