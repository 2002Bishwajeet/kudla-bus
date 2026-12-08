import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { useLocation } from '../location';
import { back, href } from '../router';
import { alertDue, alertGetOff, endTrip, loadTrip, progress, rides, saveTrip, type ActiveTrip } from '../trip';
import { Notifications } from '../ui/icons';
import { LocationPrompt } from '../ui/LocationPrompt';
import { RideStop, RideStrip } from '../ui/RideStrip';
import { RoutePlate } from '../ui/RoutePlate';
import { labelOf } from './SearchView';

const PLAN = { name: 'plan', params: {} } as const;

export function Trip({ data }: { data: NetworkData }) {
  const [trip, setTrip] = useState(loadTrip);
  if (!trip)
    return (
      <div class="page">
        <div class="card empty">
          <p>{t('trip.none')}</p>
          <a class="btn" href={href(PLAN)}>
            {t('trip.plan')}
          </a>
        </div>
      </div>
    );
  const update = (next: ActiveTrip) => {
    saveTrip(next);
    setTrip(next);
  };
  const end = () => {
    endTrip();
    setTrip(undefined);
    back(PLAN);
  };
  return <OnTrip trip={trip} data={data} onUpdate={update} onEnd={end} />;
}

/** Keeps the screen on while mounted; the browser drops the lock when the page is hidden, so take it again. */
function useWakeLock() {
  useEffect(() => {
    const wakeLock = navigator.wakeLock;
    if (!wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let live = true;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      wakeLock.request('screen').then((l) => {
        if (live) lock = l;
        else void l.release();
      }, () => {});
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', take);
      lock?.release().catch(() => {});
    };
  }, []);
}

interface OnTripProps {
  trip: ActiveTrip;
  data: NetworkData;
  onUpdate: (trip: ActiveTrip) => void;
  onEnd: () => void;
}

function OnTrip({ trip, data, onUpdate, onEnd }: OnTripProps) {
  const lang = getLang();
  const loc = useLocation();
  useWakeLock();

  const fix = loc.status === 'fresh' ? loc.fix : undefined;
  const p = fix && progress(trip.option, fix, data.stopById);
  const all = rides(trip.option);
  const leg = p ? p.leg : 0;
  const ride = all[leg];
  const last = ride.stopIds.length - 1;
  const stop = (id: string) => labelOf(data, 'stop', id, lang) || id;
  const exit = stop(ride.alightStopId);
  const warn = p && trip.alerted.includes(leg) && p.passed < last;
  const left = p && last - Math.max(p.passed, 0);
  const meta =
    left === undefined
      ? loc.status === 'locating' && t('locating')
      : left === 1
        ? t('trip.stopLeft')
        : t('trip.stopsLeft', { n: new Intl.NumberFormat(lang).format(left) });

  useEffect(() => {
    if (!p || !alertDue(trip, p)) return;
    onUpdate({ ...trip, alerted: [...trip.alerted, p.leg] });
    alertGetOff(t('getOffSoon'), exit);
  }, [fix]);

  const row = (l: number, i: number) => {
    const r = all[l];
    const passed = l < leg || (l === leg && !!p && i <= p.passed);
    const next = l === leg && !!p && i === p.passed + 1;
    const isExit = i === r.stopIds.length - 1;
    const name = stop(r.stopIds[i]);
    const text =
      i === 0 ? t('plan.board', { stop: name }) : isExit ? t(l < all.length - 1 ? 'plan.changeAt' : 'plan.getOff', { stop: name }) : name;
    return (
      <RideStop
        key={`${l}-${i}`}
        kind={passed ? 'passed' : isExit ? 'off' : undefined}
        aside={passed ? t('trip.passed') : next ? t('trip.next') : undefined}
      >
        {next || isExit ? <strong>{text}</strong> : text}
      </RideStop>
    );
  };

  return (
    <div class="page">
      <div class="trip-pinned">
        {warn && (
          <div class="alert" role="alert">
            <Notifications />
            <p>
              <span class="alert-title">{t('getOffSoon')}</span>
              {exit}
            </p>
          </div>
        )}
        <section class="card" aria-labelledby="trip-exit">
          <div class="trip-head">
            <p class="trip-routes">
              {all.map((r, l) => (
                <Fragment key={`${l}-${r.routeId}`}>
                  {l > 0 && <span class="plate-more">{t('plan.then')}</span>}
                  <RoutePlate number={data.routeById.get(r.routeId)!.number} size="large" />
                </Fragment>
              ))}
            </p>
            <button class="btn-secondary" type="button" onClick={onEnd}>
              {t('trip.end')}
            </button>
          </div>
          <h2 id="trip-exit" class="trip-exit">
            {t('plan.getOff', { stop: exit })}
          </h2>
          {meta && <p class="card-meta">{meta}</p>}
        </section>
      </div>
      {loc.status === 'idle' || loc.status === 'off' ? (
        <LocationPrompt title={t('location.tripTitle')} why={t('location.tripWhy')} off={loc.status === 'off'} onUse={loc.request} />
      ) : (
        <p class="plan-note">{t('trip.keepOpen')}</p>
      )}
      <section class="card" aria-label={t('trip.progress')}>
        <RideStrip>{all.map((r, l) => r.stopIds.map((_, i) => row(l, i)))}</RideStrip>
      </section>
    </div>
  );
}
