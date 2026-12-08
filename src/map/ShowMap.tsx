import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getLang, t } from '../i18n/t';
import { useLocation } from '../location';
import { stopName } from '../screens/SearchView';
import { BottomSheet } from '../ui/BottomSheet';
import type { MapAnswer } from './answer';
import type { MapView } from './index';
import { mapSupported } from './support';

let supported: boolean | undefined;

function MapStage({ answer }: { answer: MapAnswer }) {
  const el = useRef<HTMLDivElement>(null);
  const view = useRef<MapView | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const loc = useLocation();
  const me = loc.status === 'off' ? undefined : loc.fix;

  useEffect(() => {
    let live = true;
    import('./index')
      .then((m) => m.mapView(el.current!, answer, me, [t('attr.osm'), t('attr.map')]))
      .then((v) => {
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

  useEffect(() => view.current?.locate(me), [me?.lat, me?.lon]);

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

export function ShowMap({ answer, title }: { answer: MapAnswer; title: ComponentChildren }) {
  const [state, setState] = useState<'closed' | 'open' | 'unsupported'>('closed');
  const lang = getLang();
  const show = () => setState((supported ??= mapSupported()) ? 'open' : 'unsupported');

  return (
    <>
      <button class="btn-text map-toggle" type="button" aria-haspopup="dialog" onClick={show}>
        {t('map.show')}
      </button>
      {state === 'unsupported' && (
        <p class="map-note" role="status">
          {t('map.noWebgl')}
        </p>
      )}
      {state === 'open' && (
        <BottomSheet title={title} behind={<MapStage answer={answer} />} onClose={() => setState('closed')}>
          <ol class="sheet-stops">
            {answer.stops.map((s, i) => (
              <li key={`${i}-${s.id}`}>{stopName(s, lang)}</li>
            ))}
          </ol>
        </BottomSheet>
      )}
    </>
  );
}
