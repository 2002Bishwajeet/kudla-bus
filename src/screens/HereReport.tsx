import { number } from '../format';
import { getLang, t } from '../i18n/t';
import { askOnNextScreen, useLocation } from '../location';
import { canEmail, isRough, stopLocationHref, stopLocationMailto } from '../report';
import type { Route } from '../types';
import { LocationHelp } from '../ui/LocationPrompt';

interface HereReportProps {
  stop: string;
  route?: Route;
  version: string;
  online: boolean;
}

export function HereReport(props: HereReportProps) {
  return (
    <div class="here">
      <p>{t('here.privacy')}</p>
      <HereFix {...props} />
    </div>
  );
}

function HereFix({ stop, route, version, online }: HereReportProps) {
  const { status, fix, request } = useLocation();
  if (status !== 'fresh' || !fix) {
    const failed = status === 'off' || status === 'unavailable';
    return (
      <>
        <p role="status">{t(failed ? 'here.off' : 'here.locating')}</p>
        {status === 'off' && <LocationHelp />}
        {failed && (
          <button class="btn-text" type="button" onClick={request}>
            {t('action.retry')}
          </button>
        )}
      </>
    );
  }

  const accuracy = fix.accuracy ?? Infinity;
  const rough = isRough(accuracy);
  const report = { stop, route: route?.number, lat: fix.lat, lon: fix.lon, accuracy, version };
  return (
    <>
      <p role="status">{t(rough ? 'here.rough' : 'here.found', { m: number(Math.round(accuracy), getLang()) })}</p>
      {rough && (
        <button class="btn-text" type="button" onClick={request}>
          {t('action.retry')}
        </button>
      )}
      {online ? (
        <>
          <a class={rough ? 'btn-text' : 'btn'} href={stopLocationHref(report)} target="_blank" rel="noopener">
            {t(rough ? 'here.sendAnyway' : 'here.send')}
          </a>
          <span class="card-meta">{t('here.sendNote')}</span>
        </>
      ) : (
        <p>{t('report.offline')}</p>
      )}
      {canEmail && (
        <a class="btn-text" href={stopLocationMailto(report)}>
          {t('report.email')}
        </a>
      )}
    </>
  );
}

interface HereButtonProps {
  open: boolean;
  onToggle: (open: boolean) => void;
  'aria-label'?: string;
}

export function HereButton({ open, onToggle, ...aria }: HereButtonProps) {
  return (
    <button
      class="btn-text here-btn"
      type="button"
      {...aria}
      aria-expanded={open}
      onClick={() => {
        if (!open) askOnNextScreen();
        onToggle(!open);
      }}
    >
      {t('here.button')}
    </button>
  );
}
