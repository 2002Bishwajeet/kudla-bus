import type { ComponentChildren } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { distance, minutes, walkMinutes } from '../format';
import { getLang, t } from '../i18n/t';
import { nearby, routesAt, useLocation } from '../location';
import { stopAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { href } from '../router';
import type { LatLon } from '../routing/geo';
import { busFilter, pinned, type Pinned } from '../storage';
import type { Stop } from '../types';
import { DirectionsWalk, MyLocation, PushPin } from '../ui/icons';
import { LocationPrompt } from '../ui/LocationPrompt';
import { MapsLink } from '../ui/MapsLink';
import { useBusFilter } from '../ui/OperatorFilter';
import { RoutePlate } from '../ui/RoutePlate';
import { showSnackbar } from '../ui/Snackbar';
import { TwoPane } from '../ui/TwoPane';
import { SearchView, stopName, targetOf } from './SearchView';
import { StopDetail } from './StopDetail';

const ROUTE_PLATES = 8;

interface NearbyProps {
  data: NetworkData;
  wide: boolean;
  selected?: string;
  pins: Pinned[];
  onPins: (pins: Pinned[]) => void;
  onSearch: () => void;
  searchOverlay: (near?: LatLon) => ComponentChildren;
}

export function Nearby({ data, wide, selected, pins, onPins, onSearch, searchOverlay }: NearbyProps) {
  const lang = getLang();
  const loc = useLocation();
  const [filter, setFilter] = useBusFilter();
  const [planningFrom, setPlanningFrom] = useState(false);
  const planFrom = useRef<HTMLButtonElement>(null);
  const near = useMemo(() => loc.fix && nearby(data.network, loc.fix), [data, loc.fix]);

  const togglePin = (id: string) => {
    const stop = data.stopById.get(id)!;
    const pin = pins.find((p) => p.kind === 'stop' && p.id === id);
    if (pin) pinned.remove(pin.name);
    else if (!pinned.add({ name: stopName(stop, lang), kind: 'stop', id, lat: stop.lat, lon: stop.lon })) {
      showSnackbar({ message: 'nearby.pinsFull' });
    }
    onPins(pinned.get());
  };

  const empty = (line: string, action = t('nearby.search'), onAction = onSearch) => (
    <div class="card empty">
      <p>{line}</p>
      <button class="btn" type="button" onClick={onAction}>
        {action}
      </button>
    </div>
  );
  const away = (stop: Stop, metres: number) =>
    stop.approx ? t('distance.about', { distance: distance(metres, lang) }) : distance(metres, lang);
  const routesNear = (stopId: string) => routesAt(data.network, stopId).filter((r) => busFilter.shows(filter, r.operator));

  const idle = loc.status === 'idle';
  const off = loc.status === 'off';
  let body;
  if (off) body = null;
  else if (!near)
    body = !idle && (
      <p class="nearby-status" aria-live="polite">
        {t('locating')}
      </p>
    );
  else if (!near.stops.length && near.nearest)
    body = empty(
      t('state.noStopNearby', {
        name: stopName(near.nearest.stop, lang),
        distance: away(near.nearest.stop, near.nearest.metres),
      }),
    );
  else
    body = (
      <>
        {loc.status !== 'fresh' && (
          <p class="nearby-status" aria-live="polite">
            {t(idle ? 'location.lastKnown' : 'locating')}
          </p>
        )}
        {filter !== 'all' &&
          near.stops.every(({ stop }) => !routesNear(stop.id).length) &&
          empty(t('filter.noStops', { operator: t(`operator.${filter}`) }), t('filter.showAll'), () => setFilter('all'))}
        <ul class="stop-cards">
          {near.stops.map(({ stop, metres }) => {
            const name = stopName(stop, lang);
            const routes = routesNear(stop.id);
            const more = routes.length - ROUTE_PLATES;
            return (
              <li class="card stop-card" key={stop.id}>
                <div class="stop-card-head">
                  <a
                    class="stop-card-link card-link"
                    href={wide ? href({ name: 'nearby', params: { stop: stop.id } }) : targetOf('stop', stop.id)}
                    aria-current={stop.id === selected ? 'true' : undefined}
                  >
                    <h2 class="card-title">{name}</h2>
                    <p class="card-meta stop-card-meta">
                      {away(stop, metres)}
                      <span aria-hidden="true"> · </span>
                      <DirectionsWalk />
                      {t('nearby.walk', { time: minutes(walkMinutes(metres), lang) })}
                    </p>
                  </a>
                  <button
                    class="icon-btn"
                    type="button"
                    aria-label={t('nearby.pin', { name })}
                    aria-pressed={pins.some((p) => p.kind === 'stop' && p.id === stop.id)}
                    onClick={() => togglePin(stop.id)}
                  >
                    <PushPin />
                  </button>
                </div>
                {routes.length > 0 && (
                  <ul class="plate-row" aria-label={t('nearby.routesAt', { name })}>
                    {routes.slice(0, ROUTE_PLATES).map((r) => (
                      <li key={r.id}>
                        <a class="plate-link" href={href({ name: 'route', params: { id: r.id } })}>
                          <RoutePlate number={r.number} />
                        </a>
                      </li>
                    ))}
                    {more > 0 && <li class="plate-more">{t('nearby.moreRoutes', { n: more })}</li>}
                  </ul>
                )}
                <MapsLink mode="place" stop={stop} name={name} />
                <ShowMap answer={stopAnswer(stop)} title={name} />
              </li>
            );
          })}
        </ul>
      </>
    );

  const list = (
    <div class="page nearby">
      <button class="fab nearby-fab" type="button" aria-label={t('nearby.locate')} onClick={loc.request}>
        <MyLocation />
      </button>
      {(idle || off) && (
        <LocationPrompt title={t('location.nearbyTitle')} why={t('location.nearbyWhy')} off={off} onUse={loc.request}>
          {off && (
            <button class="btn-secondary" type="button" onClick={onSearch}>
              {t('nearby.search')}
            </button>
          )}
        </LocationPrompt>
      )}
      {body}
    </div>
  );
  const picked = selected ? data.stopById.get(selected) : undefined;
  const closePlanFrom = () => {
    setPlanningFrom(false);
    planFrom.current?.focus();
  };

  return (
    <>
      {wide ? (
        <TwoPane
          list={list}
          detail={
            picked && (
              <StopDetail stop={picked} routes={routesNear(picked.id)} data={data}>
                <button class="btn" type="button" ref={planFrom} onClick={() => setPlanningFrom(true)}>
                  {t('nearby.planFrom')}
                </button>
              </StopDetail>
            )
          }
          selected={selected}
          empty={t('pane.stop')}
        />
      ) : (
        list
      )}
      {searchOverlay(loc.fix)}
      {planningFrom && picked && (
        <SearchView data={data} near={loc.fix} from={{ kind: 'stop', id: picked.id }} onClose={closePlanFrom} />
      )}
    </>
  );
}
