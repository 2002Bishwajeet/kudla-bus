import { useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { atStop, distance, minutes, number, walkMinutes } from '../format';
import { getLang, t } from '../i18n/t';
import { stopAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { stopName } from '../names';
import { href } from '../router';
import { HereButton, HereReport } from '../screens/HereReport';
import type { Route, Stop } from '../types';
import { ChevronRight, DirectionsWalk, PushPin } from './icons';
import { MapsLink } from './MapsLink';
import { RoutePlate } from './RoutePlate';

const ROUTE_PLATES = 8;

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
  const [marking, setMarking] = useState(false);
  const name = stopName(stop, lang);
  const all = t('nearby.allRoutes', { n: number(routes.length, lang) });
  return (
    <li class="card stop-card">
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
        <HereButton open={marking} onToggle={setMarking} name={name} label="mark.button" icon />
      </div>
      {routes.length > 0 && (
        <ul class="plate-row" aria-label={t('nearby.routesAt', { name })}>
          {routes.slice(0, open ? undefined : ROUTE_PLATES).map((r) => (
            <li key={r.id}>
              <a class="plate-link" href={href({ name: 'route', params: { id: r.id } })}>
                <RoutePlate number={r.number} />
              </a>
            </li>
          ))}
          {routes.length > ROUTE_PLATES && (
            <li>
              {wide ? (
                <a class="btn-text all-routes" href={stopHref}>
                  {all}
                </a>
              ) : (
                <button class="btn-text all-routes" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                  {open ? t('nearby.fewerRoutes') : all}
                </button>
              )}
            </li>
          )}
        </ul>
      )}
      <MapsLink mode="directions" label="maps.walk" stop={stop} name={name} />
      {!wide && <ShowMap answer={stopAnswer(stop)} title={name} />}
      {marking && <HereReport stopId={stop.id} name={stop.name.en} data={data} onSent={() => setMarking(false)} />}
    </li>
  );
}
