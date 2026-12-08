import { useEffect, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { distance, number } from '../format';
import { getLang, t } from '../i18n/t';
import { useLocation } from '../location';
import { tripAnswer, tripFocus } from '../map/answer';
import { MapStage } from '../map/MapStage';
import { mapReachable } from '../map/offline';
import { ShowMap } from '../map/ShowMap';
import { mapSupported } from '../map/support';
import { stopLabel } from '../names';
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
} from '../trip';
import type { Stop } from '../types';
import { StandardSheet } from '../ui/BottomSheet';
import { EmptyState } from '../ui/EmptyState';
import { Notifications } from '../ui/icons';
import { LocationPrompt } from '../ui/LocationPrompt';
import { Phrase } from '../ui/Phrase';
import { RideStop, RideStrip } from '../ui/RideStrip';
import { RoutePlate } from '../ui/RoutePlate';
import { RidePlates, routeNumber } from '../ui/TripCard';

const PLAN = { name: 'plan', params: {} } as const;

export function Trip({ data }: { data: NetworkData }) {
  const [trip, setTrip] = useState(() => loadTrip(data));
  if (!trip)
    return (
      <div class="page">
        <EmptyState message={t('trip.none')} action={t('trip.plan')} href={href(PLAN)} />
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
  const [mapFirst, setMapFirst] = useState(() => mapSupported() && mapReachable());
  const [tapped, setTapped] = useState<Stop>();
  useWakeLock();

  const fix = loc.status === 'fresh' && loc.fix && usable(loc.fix) ? loc.fix : undefined;
  const all = rides(trip.option);
  const { leg, phase, passed } = trip;
  const ride = all[leg];
  const last = ride.stopIds.length - 1;
  const stop = (id: string) => stopLabel(data, id, lang);
  const exit = stop(ride.alightStopId);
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
          : t('trip.stopsLeft', { n: number(left, lang) });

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

  const alert = phase === 'nearGetOff' && (
    <div class="alert" role="alert">
      <Notifications />
      <p>
        <span class="alert-title">{t('getOffSoon')}</span>
        {exit}
      </p>
    </div>
  );
  const summary = (
    <>
      <div class="trip-head">
        <RidePlates data={data} rides={all} />
        <button class="btn-secondary" type="button" onClick={onEnd}>
          {t('trip.end')}
        </button>
      </div>
      <h2 id="trip-exit" class="trip-exit">
        {t('plan.getOff', { stop: exit })}
      </h2>
      {phase === 'toBoard' && (
        <p class="card-title">
          <Phrase text={t('trip.toBoard', { stop: stop(ride.boardStopId) })} slot="route">
            <RoutePlate number={routeNumber(data, ride)} />
          </Phrase>
        </p>
      )}
      {meta && <p class="card-meta">{meta}</p>}
      {lost && (
        <button class="btn-text" type="button" onClick={loc.request}>
          {t('action.retry')}
        </button>
      )}
    </>
  );
  const help =
    loc.status === 'idle' || loc.status === 'off' ? (
      <LocationPrompt title={t('location.tripTitle')} why={t('location.tripWhy')} off={loc.status === 'off'} onUse={loc.request} />
    ) : (
      <p class="plan-note">{t('trip.keepOpen')}</p>
    );
  const progress = <RideStrip>{all.map((r, l) => r.stopIds.map((_, i) => row(l, i)))}</RideStrip>;

  if (mapFirst)
    return (
      <div class="trip-view">
        <div class="sheet-behind">
          <MapStage
            answer={tripAnswer(data, trip.option)}
            loc={loc}
            follow
            focus={tripFocus(data, trip)}
            onStale={() => setMapFirst(false)}
            tapped={tapped}
            onStopTap={setTapped}
          />
        </div>
        <StandardSheet
          labelledBy="trip-exit"
          peek={
            <>
              {alert}
              <div>{summary}</div>
              {help}
            </>
          }
        >
          <section aria-label={t('trip.progress')}>{progress}</section>
        </StandardSheet>
      </div>
    );

  return (
    <div class="page">
      <div class="trip-pinned">
        {alert}
        <section class="card" aria-labelledby="trip-exit">
          {summary}
          <ShowMap
            answer={tripAnswer(data, trip.option)}
            title={
              <>
                {all.map((r, l) => (
                  <RoutePlate key={`${l}-${r.routeId}`} number={routeNumber(data, r)} />
                ))}
                → {exit}
              </>
            }
            follow
          />
        </section>
      </div>
      {help}
      <section class="card" aria-label={t('trip.progress')}>
        {progress}
      </section>
    </div>
  );
}
