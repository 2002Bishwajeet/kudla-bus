import { render, type ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { getLang, t } from '../i18n/t';
import { useLocation } from '../location';
import { stopName } from '../screens/SearchView';
import { BottomSheet } from '../ui/BottomSheet';
import type { MapAnswer } from './answer';
import { MapStage } from './MapStage';
import { mapSupported } from './support';

let supported: boolean | undefined;
export const canDrawMap = (): boolean => (supported ??= mapSupported());

function SheetMap(props: { answer: MapAnswer; follow: boolean; onStale: () => void }) {
  return <MapStage {...props} loc={useLocation()} />;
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
    <BottomSheet title={title} behind={<SheetMap answer={answer} follow={follow} onStale={close} />} onClose={close}>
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
  const show = () => (canDrawMap() ? openMap(answer, title, follow) : setUnsupported(true));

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
