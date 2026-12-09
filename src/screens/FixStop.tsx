import { useEffect, useRef, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { askOnNextScreen } from '../location';
import { MapPick } from '../map/MapPick';
import { stopName } from '../names';
import { feedback, mapMark } from '../report';
import { clientId } from '../report-queue';
import type { Route, Stop } from '../types';
import { Close, Flag, MapIcon, MyLocation } from '../ui/icons';
import { deliver, ReportForm } from '../ui/Report';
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
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => {
      d.close();
      opener?.focus();
    };
  }, []);

  const choice = (to: Step, Icon: typeof Flag, label: string, note?: string) => (
    <button
      class="list-item"
      type="button"
      onClick={() => {
        if (to === 'here') askOnNextScreen();
        setStep(to);
      }}
    >
      <Icon />
      <span class="list-item-text">
        {t(label)}
        {note && <span class="list-item-supporting">{t(note)}</span>}
      </span>
    </button>
  );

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
            <div class="sheet-head">
              <h2 class="sheet-title" id="fix-stop-title">
                {`${t('fix.button')}: ${stopName(stop, getLang())}`}
              </h2>
              <button class="icon-btn" type="button" aria-label={t('action.close')} onClick={onClose}>
                <Close />
              </button>
            </div>
            <div class="sheet-body">
              {step === 'choose' && (
                <div class="list">
                  {choice('here', MyLocation, 'fix.here')}
                  {choice('map', MapIcon, 'fix.map', 'fix.mapNote')}
                  {choice('other', Flag, 'fix.other', 'fix.otherNote')}
                </div>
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
