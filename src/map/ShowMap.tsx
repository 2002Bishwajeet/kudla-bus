import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getLang, t } from '../i18n/t';
import { liveFix, useLocation } from '../location';
import { stopName } from '../screens/SearchView';
import { BottomSheet } from '../ui/BottomSheet';
import type { MapAnswer } from './answer';
import type { MapView } from './index';
import { loadMap } from './load';
import { mapSupported } from './support';

let supported: boolean | undefined;

type MapModule = typeof import('./index');

function MapStage({ answer, follow, onStale }: { answer: MapAnswer; follow: boolean; onStale: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<{ view: MapView; Controls: MapModule['MapControls'] }>();
  const [failed, setFailed] = useState(false);
  const loc = useLocation();

  useEffect(() => {
    let live = true;
    let view: MapView | undefined;
    (async () => {
      const m = await loadMap();
      if (!m) return live && onStale();
      view = await m.mapView(el.current!, answer, liveFix(loc), [t('attr.osm'), t('attr.map')]);
      if (!live) return view.remove();
      await view.loaded;
      if (live) setMap({ view, Controls: m.MapControls });
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      view?.remove();
    };
  }, []);

  return (
    <>
      <div class="map" ref={el} />
      {map ? (
        <map.Controls view={map.view} loc={loc} follow={follow} />
      ) : (
        <p class="map-status" role="status">
          {t(failed ? 'map.failed' : 'state.loading')}
        </p>
      )}
    </>
  );
}

/**
 * The sheet gets its own root under <body>: moving or removing the list item that opened it would
 * otherwise drop the modal <dialog> out of the top layer or close it mid-use.
 */
function openMap(answer: MapAnswer, title: ComponentChildren, follow: boolean) {
  const lang = getLang();
  const host = document.body.appendChild(document.createElement('div'));
  const close = () => {
    render(null, host);
    host.remove();
  };
  render(
    <BottomSheet title={title} behind={<MapStage answer={answer} follow={follow} onStale={close} />} onClose={close}>
      <ol class="sheet-stops">
        {answer.stops.map((s, i) => (
          <li key={`${i}-${s.id}`}>{stopName(s, lang)}</li>
        ))}
      </ol>
    </BottomSheet>,
    host,
  );
}

interface ShowMapProps {
  answer: MapAnswer;
  title: ComponentChildren;
  /** Keep my location in view as it moves (the trip in progress). */
  follow?: boolean;
}

export function ShowMap({ answer, title, follow = false }: ShowMapProps) {
  const [unsupported, setUnsupported] = useState(false);
  const show = () => ((supported ??= mapSupported()) ? openMap(answer, title, follow) : setUnsupported(true));

  return (
    <>
      <button class="btn-text map-toggle" type="button" aria-haspopup="dialog" onClick={show}>
        {t('map.show')}
      </button>
      {unsupported && (
        <p class="map-note" role="status">
          {t('map.noWebgl')}
        </p>
      )}
    </>
  );
}
