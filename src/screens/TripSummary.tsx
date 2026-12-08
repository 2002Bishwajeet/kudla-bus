import type { ComponentChildren } from 'preact';
import type { NetworkData } from '../data';
import { number } from '../format';
import { getLang, t } from '../i18n/t';
import { stopLabel } from '../names';
import { rides, type ActiveTrip } from '../trip';
import { RoutePlate } from '../ui/RoutePlate';
import { routeNumber } from '../ui/TripCard';

interface TripSummaryProps {
  trip: ActiveTrip;
  data: NetworkData;
  onEnd: () => void;
  /** Location status under the lines that name the stops. */
  children: ComponentChildren;
}

/** Before boarding: where to board which bus. On board: stops left, the next stop and where to get off. */
export function TripSummary({ trip, data, onEnd, children }: TripSummaryProps) {
  const lang = getLang();
  const ride = rides(trip.option)[trip.leg];
  const stop = (id: string) => stopLabel(data, id, lang);
  const end = (
    <button class="btn-secondary trip-end" type="button" onClick={onEnd}>
      {t('trip.end')}
    </button>
  );

  if (trip.phase === 'toBoard') {
    const [before, after] = t('trip.boardAt', { stop: stop(ride.boardStopId) }).split('{route}');
    return (
      <>
        <div class="trip-head">
          <h2 id="trip-exit" class="trip-exit">
            {before}
            <RoutePlate number={routeNumber(data, ride)} size="large" />
            {after}
          </h2>
          {end}
        </div>
        <p class="trip-then">{t('trip.thenGetOff', { stop: stop(ride.alightStopId) })}</p>
        {children}
      </>
    );
  }

  const left = ride.stopIds.length - 1 - trip.passed;
  const next = ride.stopIds[trip.passed + 1];
  return (
    <>
      <div class="trip-head">
        <p class="trip-count">
          <span class="trip-count-n">{number(left, lang)}</span> <span>{t(left === 1 ? 'trip.stopToGo' : 'trip.stopsToGo')}</span>
        </p>
        <RoutePlate number={routeNumber(data, ride)} />
        {end}
      </div>
      <h2 id="trip-exit" class={trip.phase === 'nearGetOff' ? 'visually-hidden' : 'trip-exit'}>
        {t('plan.getOff', { stop: stop(ride.alightStopId) })}
      </h2>
      {next && <p class="trip-next">{t('trip.nextStop', { stop: stop(next) })}</p>}
      {children}
    </>
  );
}
