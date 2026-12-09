import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { liveFix, type LocationState } from '../location';
import type { Stop } from '../types';
import type { MapAnswer, TripFocus } from './answer';
import { ApproxStop } from './ApproxStop';
import type { MapView } from './index';
import { loadMap } from './load';
import { onThemeChange, theme } from './theme';

type MapModule = typeof import('./index');

export interface MapStageProps {
  answer: MapAnswer;
  loc: LocationState & { request: () => void };
  /** Keep my location in view as it moves (the trip in progress). */
  follow: boolean;
  focus?: TripFocus;
  /** Drawn larger and named: the stop pointed at in a list, or the one chosen. */
  lit?: Stop;
  /** Eased into the middle of the map whenever it changes. */
  centre?: Stop;
  onStale: () => void;
  /** The approximate stop explained over the map; a tap on the map sets or clears it. */
  tapped?: Stop;
  onStopTap: (stop?: Stop) => void;
  /** Let the wheel zoom the map; off for a map inside a scrolling page, where Ctrl + wheel zooms and a hint says so. */
  scrollZoom?: boolean;
  onReady?: (view: MapView) => void;
}

function useTheme(): string {
  const [current, setCurrent] = useState(theme);
  useEffect(() => onThemeChange(() => setCurrent(theme())), []);
  return current;
}

/** Draws the map afresh when the theme changes, so the basemap and its ink match it. */
export function MapStage(props: MapStageProps) {
  return <Stage key={useTheme()} {...props} />;
}

function Stage({ answer, loc, follow, focus, lit, centre, onStale, tapped, onStopTap, scrollZoom = true, onReady }: MapStageProps) {
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<{ view: MapView; Controls: MapModule['MapControls'] }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    let view: MapView | undefined;
    (async () => {
      const m = await loadMap();
      if (!m) return live && onStale();
      view = await m.mapView(el.current!, answer, liveFix(loc), [t('attr.osm'), t('attr.map')], scrollZoom);
      if (!live) return view.remove();
      await view.loaded;
      if (!live) return;
      setMap({ view, Controls: m.MapControls });
      onReady?.(view);
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      view?.remove();
    };
  }, []);

  return (
    <>
      <div class="map" ref={el} />
      {tapped && <ApproxStop key={tapped.id} stop={tapped} onClose={() => onStopTap()} />}
      {map ? (
        <map.Controls view={map.view} loc={loc} follow={follow} focus={focus} lit={lit} centre={centre} tapped={tapped} onStopTap={onStopTap} />
      ) : (
        <p class="map-status" role="status">
          {t(failed ? 'map.failed' : 'state.loading')}
        </p>
      )}
    </>
  );
}
