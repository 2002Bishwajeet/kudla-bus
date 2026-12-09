import { addProtocol, MapLibreMap, Marker, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './map.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Protocol } from 'pmtiles';
import { t } from '../i18n/t';
import type { Fix } from '../location';
import type { LatLon } from '../routing/geo';
import type { Stop } from '../types';
import type { MapAnswer } from './answer';
import { collapseOnce } from './credits';
import { edges } from './padding';
import { meRing } from './ring';
import { BEAM, bounds, exitData, frame, ME_PX, ME_SPACE, meData, nameFilters, stopData, resolveStyle, pickedStopId, TAP_LAYERS, tappedStopId, withAnswer, type Style } from './style';
import { theme } from './theme';

export { MapControls } from './MapControls';

// MapLibre looks for its worker next to its own module, which no longer exists once bundled.
setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

const MAP_DIR = new URL(`${import.meta.env.BASE_URL}map/`, location.href).href;
const STREET_ZOOM = 17;
const BEAM_PX = 48;
const BEAM_SPREAD = Math.PI / 5;
const CREDITS_OPEN_MS = 4000;

export interface MapView {
  /** Resolves once the first complete frame is drawn. */
  loaded: Promise<unknown>;
  locate(me?: Fix, heading?: number, walkTo?: LatLon): void;
  /** Eases to the point; `street` also zooms in to street level. */
  centre(p: LatLon, street?: boolean): void;
  /** The point under the middle of the map, where a picker's pin stands. */
  middle(): LatLon;
  /** Eases to show every point; when that would zoom out past `minZoom`, eases to the first one at `minZoom` instead. */
  fit(points: LatLon[], minZoom?: number): void;
  markNext(stop?: Stop): void;
  markExit(stop?: Stop, soon?: boolean): void;
  highlight(stop?: Stop): void;
  /** Calls back when someone pans the map by hand; returns the unsubscribe. */
  onPan(cb: () => void): () => void;
  /** Calls back with the approximate stop a tap lands on, or nothing for a tap elsewhere; returns the unsubscribe. */
  onStopTap(cb: (stop?: Stop) => void): () => void;
  /** Calls back with the stop whose pin, area or name a tap lands on; returns the unsubscribe. */
  onPinTap(cb: (stop: Stop) => void): () => void;
  remove(): void;
}

function beamImage(color: string): ImageData {
  const size = Math.round(BEAM_PX * 2 * devicePixelRatio);
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d')!;
  c.fillStyle = color;
  c.globalAlpha = 0.5;
  c.moveTo(size / 2, size / 2);
  c.arc(size / 2, size / 2, size / 2, -Math.PI / 2 - BEAM_SPREAD, -Math.PI / 2 + BEAM_SPREAD);
  c.fill();
  return c.getImageData(0, 0, size, size);
}

const SETTLE_MS = 3000;

export async function mapView(el: HTMLElement, answer: MapAnswer, me: Fix | undefined, attribution: string[], scrollZoom: boolean): Promise<MapView> {
  const scheme = theme();
  const res = await fetch(`${MAP_DIR}style-${scheme}.json`);
  const css = getComputedStyle(el);
  const ink = (token: string) => css.getPropertyValue(token).trim();
  const padding = () => edges(el.clientWidth, el.clientHeight);
  const fitting = () => ({ padding: padding(), maxZoom: 16, absolutePadding: true });
  const map = new MapLibreMap({
    container: el,
    style: withAnswer(
      resolveStyle((await res.json()) as Style, MAP_DIR),
      answer,
      me,
      { text: ink('--on-surface'), brand: ink('--primary-container'), surface: ink('--surface'), alert: ink('--alert'), onAlert: ink('--on-alert') },
      scheme === 'dark',
    ),
    bounds: frame(answer, me),
    fitBoundsOptions: fitting(),
    attributionControl: { compact: true, customAttribution: attribution },
    cooperativeGestures: !scrollZoom,
    locale: {
      'CooperativeGesturesHandler.WindowsHelpText': t('map.zoomCtrl'),
      'CooperativeGesturesHandler.MacHelpText': t('map.zoomCmd'),
      'CooperativeGesturesHandler.MobileHelpText': t('map.twoFingers'),
    },
  });
  map.addImage(BEAM, beamImage(ink('--primary-container')), { pixelRatio: devicePixelRatio });
  const space = Math.round(ME_PX * devicePixelRatio);
  map.addImage(ME_SPACE, new ImageData(space, space), { pixelRatio: devicePixelRatio });
  const ring = meRing();
  const meMarker = new Marker({ element: ring.el });
  let ringOn = false;
  const ringAt = (p?: LatLon) => {
    if (!p) meMarker.remove();
    else if (ringOn) meMarker.setLngLat([p.lon, p.lat]);
    else meMarker.setLngLat([p.lon, p.lat]).addTo(map);
    ringOn = !!p;
  };
  ringAt(me);
  const stops = new Map([...answer.stops, ...(answer.along || [])].map((s) => [s.id, s]));
  const named: { next?: string; exit?: string; lit?: string } = {};
  const nameOnce = () => {
    for (const [layer, filter] of Object.entries(nameFilters(named.next, named.exit, named.lit))) map.setFilter(layer, filter);
  };
  const collapseCredits = () => el.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');
  const onTap = (pick: typeof tappedStopId, cb: (stop?: Stop) => void) => {
    const sub = map.on('click', (e) => {
      const id = pick(map.queryRenderedFeatures(e.point, { layers: TAP_LAYERS }));
      cb(id ? stops.get(id) : undefined);
    });
    return () => sub.unsubscribe();
  };
  return {
    loaded: map.once('load').then(async () => {
      map.resize();
      map.fitBounds(frame(answer, me), { ...fitting(), animate: false });
      map.triggerRepaint();
      await Promise.race([map.once('idle'), new Promise((done) => setTimeout(done, SETTLE_MS))]);
      collapseOnce(collapseCredits, CREDITS_OPEN_MS, (cb) => {
        const sub = map.on('movestart', cb);
        return () => sub.unsubscribe();
      });
    }),
    locate: (p, heading, walkTo) => {
      map.getSource<GeoJSONSource>('me')?.setData(meData(p, heading, walkTo));
      ringAt(p);
    },
    centre: (p, street) =>
      map.easeTo({ center: [p.lon, p.lat], zoom: street ? Math.max(map.getZoom(), STREET_ZOOM) : undefined, padding: padding() }),
    middle: () => {
      const { lng, lat } = map.unproject([el.clientWidth / 2, el.clientHeight / 2]);
      return { lat, lon: lng };
    },
    fit: (points, minZoom = 0) => {
      const fit = fitting();
      const zoom = map.cameraForBounds(bounds(points), fit)?.zoom ?? 0;
      if (zoom >= minZoom) map.fitBounds(bounds(points), fit);
      else map.easeTo({ center: [points[0].lon, points[0].lat], zoom: minZoom, padding: fit.padding });
    },
    markNext: (stop) => {
      map.getSource<GeoJSONSource>('next')?.setData(stopData(stop));
      named.next = stop?.id;
      nameOnce();
    },
    markExit: (stop, soon) => {
      map.getSource<GeoJSONSource>('exit')?.setData(exitData(stop, soon));
      named.exit = stop?.id;
      nameOnce();
    },
    highlight: (stop) => {
      map.getSource<GeoJSONSource>('lit')?.setData(stopData(stop));
      named.lit = stop?.id;
      nameOnce();
    },
    onPan: (cb) => {
      const sub = map.on('dragstart', cb);
      return () => sub.unsubscribe();
    },
    onStopTap: (cb) => onTap(tappedStopId, cb),
    onPinTap: (cb) => onTap(pickedStopId, (stop) => stop && cb(stop)),
    remove: () => {
      ring.stop();
      map.remove();
    },
  };
}
