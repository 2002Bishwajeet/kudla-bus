import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getLang, t } from '../i18n/t';
import { useLocation } from '../location';
import { stopName } from '../screens/SearchView';
import { BottomSheet } from '../ui/BottomSheet';
import type { MapAnswer } from './answer';
import type { MapView } from './index';
import { loadMap } from './load';
import { mapSupported } from './support';

let supported: boolean | undefined;

function MapStage({ answer, onStale }: { answer: MapAnswer; onStale: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const loc = useLocation();
  const me = loc.status === 'off' ? undefined : loc.fix;

  useEffect(() => {
    let live = true;
    loadMap()
      .then((m) => m?.mapView(el.current!, answer, me, [t('attr.osm'), t('attr.map')]))
      .then((v) => {
        if (!v) return live && onStale();
        if (!live) return v.remove();
        view.current = v;
        return v.loaded;
      })
      .then(
        () => live && setStatus('ready'),
        () => live && setStatus('failed'),
      );
    return () => {
      live = false;
      view.current?.remove();
    };
  }, []);

  useEffect(() => view.current?.locate(me), [me?.lat, me?.lon, status]);

  return (
    <>
      <div class="map" ref={el} />
      {status !== 'ready' && (
        <p class="map-status" role="status">
          {t(status === 'failed' ? 'map.failed' : 'state.loading')}
        </p>
      )}
    </>
  );
}

/**
 * The sheet gets its own root under <body>: moving or removing the list item that opened it would
 * otherwise drop the modal <dialog> out of the top layer or close it mid-use.
 */
function openMap(answer: MapAnswer, title: ComponentChildren) {
  const lang = getLang();
  const host = document.body.appendChild(document.createElement('div'));
  const close = () => {
    render(null, host);
    host.remove();
  };
  render(
    <BottomSheet title={title} behind={<MapStage answer={answer} onStale={close} />} onClose={close}>
      <ol class="sheet-stops">
        {answer.stops.map((s, i) => (
          <li key={`${i}-${s.id}`}>{stopName(s, lang)}</li>
        ))}
      </ol>
    </BottomSheet>,
    host,
  );
}

export function ShowMap({ answer, title }: { answer: MapAnswer; title: ComponentChildren }) {
  const [unsupported, setUnsupported] = useState(false);
  const show = () => ((supported ??= mapSupported()) ? openMap(answer, title) : setUnsupported(true));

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
