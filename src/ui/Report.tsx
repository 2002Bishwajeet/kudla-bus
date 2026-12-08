import { useEffect, useId, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { t } from '../i18n/t';
import { canEmail, correctionHref, correctionMailto, type Correction, type ShownRide } from '../report';
import { Flag } from './icons';

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    addEventListener('online', on);
    addEventListener('offline', on);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', on);
    };
  }, []);
  return online;
}

export const shownRide = (data: NetworkData, route: string, stopIds: string[]): ShownRide => ({
  route,
  stops: stopIds.map((id) => data.stopById.get(id)!.name.en),
});

export function WrongBus({ report }: { report: Correction }) {
  const online = useOnline();
  const hint = useId();
  return (
    <div class="report">
      {online ? (
        <>
          <a class="btn-text" href={correctionHref(report)} target="_blank" rel="noopener">
            <Flag />
            {t('report.wrongBus')}
          </a>
          {canEmail && (
            <a class="btn-text" href={correctionMailto(report)}>
              {t('report.email')}
            </a>
          )}
        </>
      ) : (
        <>
          <button class="btn-text" type="button" disabled aria-describedby={hint}>
            <Flag />
            {t('report.wrongBus')}
          </button>
          <p id={hint} class="list-note">
            {t('report.offline')}
          </p>
        </>
      )}
    </div>
  );
}

export const DataNotice = ({ version }: { version: string }) => (
  <>
    {t('notice.data')}{' '}
    <a href={correctionHref({ shown: [], version })} target="_blank" rel="noopener">
      {t('notice.fix')}
    </a>
  </>
);
