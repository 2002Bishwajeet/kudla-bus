import { useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { askOnNextScreen } from '../location';
import { MapPick } from '../map/MapPick';
import { useMapReachable } from '../map/ShowMap';
import { mapSupported } from '../map/support';
import { stopName } from '../names';
import { feedback, mapMark } from '../report';
import { clientId } from '../report-queue';
import type { Route, Stop } from '../types';
import { SheetHead, useModal } from '../ui/BottomSheet';
import { Flag, MapIcon, MyLocation } from '../ui/icons';
import { ListRow } from '../ui/ListRow';
import { deliver, ReportForm, useRefocus } from '../ui/Report';
import { HereReport } from './HereReport';

type Step = 'choose' | 'here' | 'map' | 'other';

interface FixStopProps {
  stop: Stop;
  route?: Route;
  data: NetworkData;
  onClose: () => void;
}

/** "Fix this stop": mark it from the stop, pick its right spot on the map, or say what else is wrong. */
export function FixStop({ stop, route, data, onClose }: FixStopProps) {
  const [step, setStep] = useState<Step>('choose');
  const dialog = useModal();
  const body = useRefocus<HTMLDivElement>(step);

  const canMap = useMapReachable() && mapSupported();
  const choose = (to: Step) => () => {
    if (to === 'here') askOnNextScreen();
    setStep(to);
  };

  return (
    <dialog
      ref={dialog}
      class={step === 'map' ? 'sheet-dialog' : 'sheet-dialog fix-stop'}
      aria-label={step === 'map' ? t('fix.map') : undefined}
      aria-labelledby={step === 'map' ? undefined : 'fix-stop-title'}
      onCancel={(e) => {
        e.preventDefault();
        if (step === 'map') setStep('choose');
        else onClose();
      }}
    >
      {step === 'map' ? (
        <MapPick
          at={stop}
          title={t('fix.map')}
          onPick={(at) => {
            deliver(mapMark(stop.id, route?.id, at, clientId()));
            onClose();
          }}
          onBack={() => setStep('choose')}
        />
      ) : (
        <>
          <div class="sheet-behind" onClick={onClose} />
          <section class="sheet">
            <SheetHead id="fix-stop-title" title={`${t('fix.button')}: ${stopName(stop, getLang())}`} onClose={onClose} />
            <div class="sheet-body" ref={body} tabIndex={-1}>
              {step === 'choose' && (
                <ul class="list">
                  <ListRow icon={MyLocation} label={t('fix.here')} onClick={choose('here')} />
                  {canMap && <ListRow icon={MapIcon} label={t('fix.map')} note={t('fix.mapNote')} onClick={choose('map')} />}
                  <ListRow icon={Flag} label={t('fix.other')} note={t('fix.otherNote')} onClick={choose('other')} />
                </ul>
              )}
              {step === 'here' && <HereReport stopId={stop.id} name={stop.name.en} route={route} data={data} onSent={onClose} />}
              {step === 'other' && <ReportForm toReport={(text, client) => feedback(text, client, { stopId: stop.id, route: route?.id })} onSent={onClose} />}
            </div>
          </section>
        </>
      )}
    </dialog>
  );
}
