import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { distance } from '../format';
import { getLang, t } from '../i18n/t';
import { useLocation } from '../location';
import { tripAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { back, href } from '../router';
import { walkMetres } from '../routing/geo';
import {
  advance,
  alertDue,
  alertGetOff,
  endTrip,
  fromRoute,
  loadTrip,
  OFF_ROUTE_METRES,
  rides,
  saveTrip,
  usable,
  type ActiveTrip,
  type Ride,
} from '../trip';
import { Notifications } from '../ui/icons';
import { LocationPrompt } from '../ui/LocationPrompt';
import { RideStop, RideStrip } from '../ui/RideStrip';
import { RoutePlate } from '../ui/RoutePlate';
import { labelOf } from './SearchView';

const PLAN = { name: 'plan', params: {} } as const;

export function Trip({ data }: { data: NetworkData }) {
  const [trip, setTrip] = useState(() => loadTrip(data));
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

  const fix = loc.status === 'fresh' && loc.fix && usable(loc.fix) ? loc.fix : undefined;
  const all = rides(trip.option);
  const { leg, phase, passed } = trip;
  const ride = all[leg];
  const last = ride.stopIds.length - 1;
  const stop = (id: string) => labelOf(data, 'stop', id, lang) || id;
  const routeNumber = (r: Ride) => data.routeById.get(r.routeId)!.number;
  const exit = stop(ride.alightStopId);
  const [goTo, andBoard] = t('trip.toBoard', { stop: stop(ride.boardStopId) }).split('{route}');
  const left = last - Math.max(passed, 0);
  const away = fix ? fromRoute(trip, fix, data.stopById) : 0;
  const far = away > OFF_ROUTE_METRES;
  const lost = loc.status === 'unavailable';
  const meta = !fix
    ? lost
      ? t('here.off')
      : (loc.status === 'locating' || loc.status === 'fresh') && t('locating')
    : phase === 'toBoard'
      ? far
        ? t('trip.fromRoute', { distance: distance(away, lang) })
        : t('plan.walking', { distance: distance(walkMetres(fix, data.stopById.get(ride.boardStopId)!), lang) })
      : far && phase !== 'arrived'
        ? t('trip.offRoute')
        : left === 1
          ? t('trip.stopLeft')
          : t('trip.stopsLeft', { n: new Intl.NumberFormat(lang).format(left) });

  useEffect(() => {
    if (!fix) return;
    const next = advance(trip, fix, data.stopById);
    if (next === trip) return;
    onUpdate(next);
    if (alertDue(trip, next)) alertGetOff(t('getOffSoon'), exit);
  }, [fix]);

  const row = (l: number, i: number) => {
    const r = all[l];
    const gone = l < leg || (l === leg && i <= passed);
    const next = l === leg && i === passed + 1;
    const isExit = i === r.stopIds.length - 1;
    const name = stop(r.stopIds[i]);
    const text =
      i === 0 ? t('plan.board', { stop: name }) : isExit ? t(l < all.length - 1 ? 'plan.changeAt' : 'plan.getOff', { stop: name }) : name;
    return (
      <RideStop
        key={`${l}-${i}`}
        kind={gone ? 'passed' : isExit ? 'off' : undefined}
        aside={gone ? t('trip.passed') : next ? t('trip.next') : undefined}
      >
        {next || isExit ? <strong>{text}</strong> : text}
      </RideStop>
    );
  };

  return (
    <div class="page">
      <div class="trip-pinned">
        {phase === 'nearGetOff' && (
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
                  <RoutePlate number={routeNumber(r)} size="large" />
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
          {phase === 'toBoard' && (
            <p class="card-title">
              {goTo}
              <RoutePlate number={routeNumber(ride)} />
              {andBoard}
            </p>
          )}
          {meta && <p class="card-meta">{meta}</p>}
          {lost && (
            <button class="btn-text" type="button" onClick={loc.request}>
              {t('action.retry')}
            </button>
          )}
          <ShowMap
            answer={tripAnswer(data, trip.option)}
            title={
              <>
                {all.map((r, l) => (
                  <RoutePlate key={`${l}-${r.routeId}`} number={routeNumber(r)} />
                ))}
                → {exit}
              </>
            }
            follow
          />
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
