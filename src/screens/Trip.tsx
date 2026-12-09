import { useEffect, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { distance } from '../format';
import { getLang, t } from '../i18n/t';
import { useLocation } from '../location';
import { tripAnswer, tripFocus } from '../map/answer';
import { MapStage } from '../map/MapStage';
import { ShowMap, useMapReachable } from '../map/ShowMap';
import { mapSupported } from '../map/support';
import { stopLabel } from '../names';
import { back, href } from '../router';
import { rideEnds } from '../routing/boarding';
import { walkMetres } from '../routing/geo';
import {
  advance,
  alertDue,
  alertGetOff,
  endTrip,
  fromRoute,
  loadTrip,
  OFF_ROUTE_METRES,
  passedStops,
  resumeTrip,
  rides,
  saveTrip,
  usable,
  type ActiveTrip,
} from '../trip';
import type { Stop } from '../types';
import { ApproxMark } from '../ui/ApproxMark';
import { StandardSheet } from '../ui/BottomSheet';
import { EmptyState } from '../ui/EmptyState';
import { Notifications } from '../ui/icons';
import { LocationPrompt } from '../ui/LocationPrompt';
import { RoutePlate } from '../ui/RoutePlate';
import { showSnackbar } from '../ui/Snackbar';
import { routeNumber } from '../ui/TripCard';
import { TripStops } from './TripStops';
import { TripSummary } from './TripSummary';

const PLAN = { name: 'plan', params: {} } as const;
const TRIP = { name: 'trip', params: {} } as const;

export function Trip({ data, wide }: { data: NetworkData; wide: boolean }) {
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
    showSnackbar({
      message: 'trip.ended',
      actionLabel: 'action.undo',
      onAction: () => {
        if (resumeTrip()) location.hash = href(TRIP);
      },
    });
  };
  return <OnTrip trip={trip} data={data} wide={wide} onUpdate={update} onEnd={end} />;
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
  wide: boolean;
  onUpdate: (trip: ActiveTrip) => void;
  onEnd: () => void;
}

function OnTrip({ trip, data, wide, onUpdate, onEnd }: OnTripProps) {
  const lang = getLang();
  const loc = useLocation();
  const reachable = useMapReachable();
  const [stale, setStale] = useState(false);
  const [shown, setShown] = useState(false);
  const mapFirst = mapSupported() && !stale && (shown || reachable);
  if (mapFirst && !shown) setShown(true);
  const [tapped, setTapped] = useState<Stop>();
  useWakeLock();

  const fix = loc.status === 'fresh' && loc.fix && usable(loc.fix) ? loc.fix : undefined;
  const all = rides(trip.option);
  const { phase } = trip;
  const boarding = phase === 'toBoard';
  const ride = all[trip.leg];
  const exit = stopLabel(data, ride.alightStopId, lang);
  const away = fix ? fromRoute(trip, fix, data.stopById) : 0;
  const far = away > OFF_ROUTE_METRES;
  const lost = loc.status === 'unavailable';
  const meta = !fix
    ? lost
      ? t('here.off')
      : (loc.status === 'locating' || loc.status === 'fresh') && t('locating')
    : boarding
      ? far
        ? t('trip.fromRoute', { distance: distance(away, lang) })
        : t('plan.walking', { distance: distance(walkMetres(fix, rideEnds(data.stopById, ride).board), lang) })
      : far && phase !== 'arrived' && t('trip.offRoute');

  useEffect(() => {
    if (!fix) return;
    const next = advance(trip, fix, data.stopById, data.routeById);
    if (next === trip) return;
    onUpdate(next);
    if (alertDue(trip, next)) alertGetOff(t('getOffSoon'), exit);
  }, [fix]);

  const alert = phase === 'nearGetOff' && (
    <div class="alert" role="alert">
      <Notifications />
      <p>
        <span class="alert-title">{t('getOffSoon')}</span>
        <span class="alert-stop">{exit}</span>
      </p>
    </div>
  );
  const summary = (
    <TripSummary trip={trip} data={data} onEnd={onEnd}>
      {meta && <p class="card-meta">{meta}</p>}
      {boarding && <ApproxMark data={data} ride={ride} end="board" />}
      {lost && (
        <button class="btn-text" type="button" onClick={loc.request}>
          {t('action.retry')}
        </button>
      )}
    </TripSummary>
  );
  const prompt = (loc.status === 'idle' || loc.status === 'off') && (
    <LocationPrompt title={t('location.tripTitle')} why={t('location.tripWhy')} off={loc.status === 'off'} onUse={loc.request} />
  );
  const keepOpen = <p class="plan-note">{t('trip.keepOpen')}</p>;
  const near = phase === 'nearGetOff' || phase === 'arrived' ? ride : undefined;
  const progress = <TripStops option={trip.option} gone={passedStops(trip)} near={near} data={data} />;

  if (mapFirst) {
    const sheet = (
      <StandardSheet
        labelledBy="trip-exit"
        open={wide}
        peek={
          <>
            {alert}
            <div>{summary}</div>
            {prompt || (boarding && keepOpen)}
          </>
        }
      >
        {!prompt && !boarding && keepOpen}
        <section aria-label={t('trip.progress')}>{progress}</section>
      </StandardSheet>
    );
    return (
      <div class="trip-view">
        {wide && sheet}
        <div class="sheet-behind">
          <MapStage
            answer={tripAnswer(data, trip.option)}
            loc={loc}
            follow
            focus={tripFocus(data, trip)}
            onStale={() => setStale(true)}
            tapped={tapped}
            onStopTap={setTapped}
          />
        </div>
        {!wide && sheet}
      </div>
    );
  }

  return (
    <div class="page">
      <div class="trip-pinned">
        {alert}
        <section class="card" aria-labelledby="trip-exit">
          {summary}
          {(!wide || !mapSupported()) && (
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
          )}
        </section>
      </div>
      {prompt || keepOpen}
      <section class="card" aria-label={t('trip.progress')}>
        {progress}
      </section>
    </div>
  );
}
