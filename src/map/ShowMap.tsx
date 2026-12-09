import { render, type ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { getLang, t } from '../i18n/t';
import { useLocation } from '../location';
import { stopName } from '../names';
import type { Stop } from '../types';
import { BottomSheet } from '../ui/BottomSheet';
import { MapIcon } from '../ui/icons';
import { useOnline } from '../ui/Report';
import { InDetailPane } from '../ui/TwoPane';
import type { MapAnswer } from './answer';
import { MapStage, type MapStageProps } from './MapStage';
import { mapReachable } from './offline';
import { mapSupported } from './support';

/** Whether a map can be drawn now: online, or with the offline map saved. Re-renders when the connection comes or goes. */
export const useMapReachable = (): boolean => useOnline() || mapReachable();

type SheetMapProps = Omit<MapStageProps, 'loc'>;

function SheetMap(props: SheetMapProps) {
  return <MapStage {...props} loc={useLocation()} />;
}

type PaneMapProps = Pick<MapStageProps, 'focus' | 'lit' | 'centre' | 'onReady' | 'onFail' | 'onRestore'>;

function InlineMap({ answer, follow, scrollZoom, onFail, ...pane }: PaneMapProps & { answer: MapAnswer; follow: boolean; scrollZoom: boolean }) {
  const [tapped, setTapped] = useState<Stop>();
  const [stale, setStale] = useState(false);
  const reachable = useMapReachable();
  return stale || !reachable ? null : (
    <div class="sheet-behind map-inline">
      <SheetMap
        answer={answer}
        follow={follow}
        scrollZoom={scrollZoom}
        {...pane}
        onFail={onFail}
        onStale={() => {
          setStale(true);
          onFail?.();
        }}
        tapped={tapped}
        onStopTap={setTapped}
      />
    </div>
  );
}

const answerKey = ({ lines, stops }: MapAnswer) => [...lines.flat().map((s) => s.id), ...stops.map((s) => s.id).sort()].join();

interface MapSheetProps {
  answer: MapAnswer;
  title: ComponentChildren;
  follow: boolean;
  onClose: () => void;
}

function MapSheet({ answer, title, follow, onClose }: MapSheetProps) {
  const [tapped, setTapped] = useState<Stop>();
  const lang = getLang();
  return (
    <BottomSheet
      title={title}
      behind={<SheetMap answer={answer} follow={follow} onStale={onClose} tapped={tapped} onStopTap={setTapped} />}
      onClose={onClose}
    >
      <ol class="sheet-stops">
        {answer.stops.map((s, i) => (
          <li key={`${i}-${s.id}`}>
            {s.approx ? (
              <>
                <button class="btn-text" type="button" aria-expanded={tapped?.id === s.id} onClick={() => setTapped(s)}>
                  {stopName(s, lang)}
                </button>
                <span class="card-meta">{t('route.approx')}</span>
              </>
            ) : (
              stopName(s, lang)
            )}
          </li>
        ))}
      </ol>
    </BottomSheet>
  );
}

/**
 * The sheet gets its own root under <body>: moving or removing the list item that opened it would
 * otherwise drop the modal <dialog> out of the top layer or close it mid-use.
 */
function openMap(answer: MapAnswer, title: ComponentChildren, follow: boolean) {
  const host = document.body.appendChild(document.createElement('div'));
  const close = () => {
    render(null, host);
    host.remove();
  };
  render(<MapSheet answer={answer} title={title} follow={follow} onClose={close} />, host);
}

interface ShowMapProps extends PaneMapProps {
  answer: MapAnswer;
  title: ComponentChildren;
  /** Keep my location in view as it moves (the trip in progress). */
  follow?: boolean;
  outlined?: boolean;
  /** Let the wheel zoom the map drawn in the detail pane; off where the pane scrolls past it, so Ctrl + wheel zooms instead. */
  scrollZoom?: boolean;
}

export function ShowMap({ answer, title, follow = false, outlined = false, scrollZoom = false, ...pane }: ShowMapProps) {
  if (!mapSupported()) return <p class="map-note">{t('map.unsupported')}</p>;
  return (
    <InDetailPane.Consumer>
      {(inPane) =>
        inPane ? (
          <InlineMap key={answerKey(answer)} answer={answer} follow={follow} scrollZoom={scrollZoom} {...pane} />
        ) : (
          <button class={`${outlined ? 'btn-secondary' : 'btn-text'} map-toggle`} type="button" aria-haspopup="dialog" onClick={() => openMap(answer, title, follow)}>
            <MapIcon />
            {t('map.show')}
          </button>
        )
      }
    </InDetailPane.Consumer>
  );
}
