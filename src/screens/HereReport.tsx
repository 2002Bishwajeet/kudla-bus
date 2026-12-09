import type { ComponentChildren } from 'preact';
import { useId, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { number } from '../format';
import { getLang, t } from '../i18n/t';
import { askOnNextScreen, routesAt, useLocation } from '../location';
import { stopLabel } from '../names';
import { canEmail, isRough, stopLocationHref, stopLocationMailto, stopMark, towards } from '../report';
import { clientId, firstReport, REPORTS_URL } from '../report-queue';
import type { Route } from '../types';
import { ChipGroup } from '../ui/ChipGroup';
import { LocationOn } from '../ui/icons';
import { LocationHelp } from '../ui/LocationPrompt';
import { deliver, useOnline, useToggleFocus } from '../ui/Report';
import { RoutePlate } from '../ui/RoutePlate';

interface HereReportProps {
  /** Absent for a stop the data names but does not locate. */
  stopId?: string;
  /** In English, as the data and the GitHub draft name it. */
  name: string;
  /** The route the rider came from: its bus is picked to start with. */
  route?: Route;
  data: NetworkData;
  onSent: () => void;
}

type Located = { lat: number; lon: number; accuracy: number };

const BUS_CHIPS = 8;

export function HereReport({ stopId, name, route, data, onSent }: HereReportProps) {
  const online = useOnline();
  const id = useId();
  const [bus, setBus] = useState(route?.id);
  const [toward, setToward] = useState<string>();
  const [allBuses, setAllBuses] = useState(false);
  const lang = getLang();
  const routes = stopId ? routesAt(data.network, stopId) : route ? [route] : [];
  const shown = routes.filter((r, i) => allBuses || i < BUS_CHIPS || r.id === bus);
  const picked = routes.find((r) => r.id === bus);
  const ways = picked && stopId ? towards(picked, stopId) : [];
  const pickBus = (b: string) => {
    setBus(b);
    setToward(undefined);
  };

  const toWorker = (fix: Located, label: string, cls: string) => (
    <button
      class={cls}
      type="button"
      onClick={() => {
        deliver(stopMark({ stopId, stop: name, route: picked?.id, toward, ...fix }, clientId()));
        onSent();
      }}
    >
      {label}
    </button>
  );

  const toGitHub = (fix: Located, label: string, cls: string) => {
    const draft = { stop: name, route: picked?.number, toward: toward && stopLabel(data, toward, 'en'), ...fix, version: data.network.version };
    return (
      <>
        {online ? (
          <>
            <a class={cls} href={stopLocationHref(draft)} target="_blank" rel="noopener">
              {label}
            </a>
            <span class="card-meta">{t('here.sendNote')}</span>
          </>
        ) : (
          <p>{t('report.offline')}</p>
        )}
        {canEmail && (
          <a class="btn-text" href={stopLocationMailto(draft)}>
            {t('report.email')}
          </a>
        )}
      </>
    );
  };

  return (
    <div class="here">
      {REPORTS_URL ? firstReport() && <p>{t('mark.privacy')}</p> : <p>{t('here.privacy')}</p>}
      {routes.length > 0 && (
        <ChipGroup
          name={`${id}-bus`}
          legend={t('mark.bus')}
          options={shown.map((r) => [r.id, <RoutePlate number={r.number} />])}
          value={bus}
          onChange={pickBus}
        />
      )}
      {routes.length > BUS_CHIPS && (
        <button class="btn-text all-routes" type="button" aria-expanded={allBuses} onClick={() => setAllBuses(!allBuses)}>
          {allBuses ? t('nearby.fewerRoutes') : t('nearby.allRoutes', { n: number(routes.length, lang) })}
        </button>
      )}
      {ways.length > 0 && (
        <ChipGroup
          name={`${id}-toward`}
          legend={t('mark.toward')}
          options={ways.map((w) => [w, stopLabel(data, w, lang)])}
          value={toward}
          onChange={setToward}
        />
      )}
      <HereFix>
        {(fix, rough) => (REPORTS_URL ? toWorker : toGitHub)(fix, t(rough ? 'here.sendAnyway' : 'here.send'), rough ? 'btn-text' : 'btn')}
      </HereFix>
    </div>
  );
}

function HereFix({ children }: { children: (fix: Located, rough: boolean) => ComponentChildren }) {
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
  return (
    <>
      <p role="status">{t(rough ? 'here.rough' : 'here.found', { m: number(Math.round(accuracy), getLang()) })}</p>
      {rough && (
        <button class="btn-text" type="button" onClick={request}>
          {t('action.retry')}
        </button>
      )}
      {children({ lat: fix.lat, lon: fix.lon, accuracy }, rough)}
    </>
  );
}

interface HereButtonProps {
  open: boolean;
  onToggle: (open: boolean) => void;
  /** The stop, when the button sits among others like it. */
  name?: string;
  label?: 'here.button' | 'mark.button';
  icon?: boolean;
}

export function HereButton({ open, onToggle, name, label = 'here.button', icon }: HereButtonProps) {
  const toggle = useToggleFocus(open);
  const text = t(label);
  return (
    <button
      ref={toggle}
      class={icon ? 'icon-btn here-btn' : 'btn-text here-btn'}
      type="button"
      aria-label={name && `${text}: ${name}`}
      aria-expanded={open}
      onClick={() => {
        if (!open) askOnNextScreen();
        onToggle(!open);
      }}
    >
      {icon ? <LocationOn /> : text}
    </button>
  );
}
