import { useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { atStop, distance, minutes, number, walkMinutes } from '../format';
import { getLang, t } from '../i18n/t';
import { stopAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { stopName } from '../names';
import { isUnconfirmed } from '../route-labels';
import { href } from '../router';
import type { Route, Stop } from '../types';
import { AllBusesToggle, allBusesLabel, BUS_FOLD } from './AllBuses';
import { FixStopButton } from './FixStopButton';
import { ChevronRight, DirectionsWalk, LocationOn, PushPin } from './icons';
import { MapsLink } from './MapsLink';
import { RoutePlate } from './RoutePlate';

interface StopCardProps {
  stop: Stop;
  metres: number;
  routes: Route[];
  stopHref: string;
  /** Wide layouts open the stop and its map beside the list; phones have none, so "All N buses" and the map open in place. */
  wide: boolean;
  selected: boolean;
  pinned: boolean;
  onPin: () => void;
  data: NetworkData;
}

export function StopCard({ stop, metres, routes, stopHref, wide, selected, pinned, onPin, data }: StopCardProps) {
  const lang = getLang();
  const [open, setOpen] = useState(false);
  const name = stopName(stop, lang);
  const confirmed = routes.filter((r) => !isUnconfirmed(r)).length;
  const more = confirmed > BUS_FOLD ? allBusesLabel(confirmed) : t('nearby.moreUnconfirmed', { n: number(routes.length - BUS_FOLD, lang) });
  return (
    <li class="card stop-card" data-stop={stop.id}>
      <div class="stop-card-head">
        <a class="stop-card-link card-link" href={stopHref} aria-current={selected ? 'true' : undefined}>
          <h2 class="card-title">
            {name}
            <ChevronRight />
          </h2>
          <p class="card-meta stop-card-meta">
            {atStop(stop, metres) ? (
              t('nearby.atStop')
            ) : (
              <>
                {distance(metres, lang)}
                <span aria-hidden="true"> · </span>
                <DirectionsWalk />
                {t('nearby.walk', { time: minutes(walkMinutes(metres), lang) })}
              </>
            )}
          </p>
        </a>
        <button class="icon-btn" type="button" aria-label={t('nearby.pin', { name })} aria-pressed={pinned} onClick={onPin}>
          <PushPin />
        </button>
        <FixStopButton stop={stop} data={data} class={wide ? 'btn-text' : 'icon-btn'}>
          <LocationOn />
          <span class={wide ? undefined : 'visually-hidden'}>{t('fix.button')}</span>
        </FixStopButton>
      </div>
      {routes.length > 0 && (
        <ul class="plate-row" aria-label={t('nearby.routesAt', { name })}>
          {routes.slice(0, open ? undefined : BUS_FOLD).map((r) => (
            <li key={r.id}>
              <a class="plate-link" href={href({ name: 'route', params: { id: r.id } })}>
                <RoutePlate number={r.number} unconfirmed={isUnconfirmed(r)} />
              </a>
            </li>
          ))}
          {routes.length > BUS_FOLD && (
            <li>
              {wide ? (
                <a class="btn-text all-routes" href={stopHref}>
                  {more}
                </a>
              ) : (
                <AllBusesToggle open={open} label={more} onToggle={setOpen} />
              )}
            </li>
          )}
        </ul>
      )}
      <MapsLink mode="directions" label="maps.walk" stop={stop} name={name} />
      {!wide && <ShowMap answer={stopAnswer(stop)} title={name} />}
    </li>
  );
}
