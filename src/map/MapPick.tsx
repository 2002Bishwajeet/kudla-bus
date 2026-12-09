import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { useLocation } from '../location';
import type { LatLon } from '../routing/geo';
import type { Stop } from '../types';
import { ArrowBack, LocationOn } from '../ui/icons';
import { stopAnswer } from './answer';
import type { MapView } from './index';
import { MapStage } from './MapStage';

const NOTHING = { lines: [], stops: [] };

interface MapPickProps {
  /** The stop to start on, shown on the map. */
  at?: Stop;
  title?: string;
  onPick: (at: LatLon) => void;
  onBack: () => void;
}

export function MapPick({ at, title = t('search.onMap'), onPick, onBack }: MapPickProps) {
  const loc = useLocation();
  const [view, setView] = useState<MapView>();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <>
      <div class="search-view-bar map-pick-bar">
        <button ref={back} class="icon-btn" type="button" aria-label={t('action.back')} onClick={onBack}>
          <ArrowBack />
        </button>
        <h2 class="map-pick-title">{title}</h2>
      </div>
      <div class="sheet-behind">
        <MapStage answer={at ? stopAnswer(at) : NOTHING} loc={loc} follow={false} centre={at} onStale={onBack} onStopTap={() => {}} onReady={setView} />
        <LocationOn class="map-pick-pin" />
      </div>
      <div class="map-pick-foot">
        <button class="btn" type="button" disabled={!view} onClick={() => onPick(view!.middle())}>
          {t('search.useSpot')}
        </button>
      </div>
    </>
  );
}
