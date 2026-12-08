import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { atStop, distance, minutes, number, walkMinutes } from '../format';
import { getLang, t } from '../i18n/t';
import { nearby, routesAt, useLocation } from '../location';
import { stopAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { stopName, targetOf } from '../names';
import { href } from '../router';
import type { LatLon } from '../routing/geo';
import { busFilter, pinned, type Pinned } from '../storage';
import type { Stop } from '../types';
import { EmptyState } from '../ui/EmptyState';
import { ChevronRight, DirectionsWalk, MyLocation, PushPin } from '../ui/icons';
import { LocationPrompt } from '../ui/LocationPrompt';
import { MapsLink } from '../ui/MapsLink';
import { useBusFilter } from '../ui/OperatorFilter';
import { RoutePlate } from '../ui/RoutePlate';
import { showSnackbar } from '../ui/Snackbar';
import { TwoPane } from '../ui/TwoPane';
import { SearchView } from './SearchView';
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
  const [allAt, setAllAt] = useState<string[]>([]);
  const planFrom = useRef<HTMLButtonElement>(null);
  const near = loc.fix && nearby(data.network, loc.fix);

  const togglePin = (stop: Stop) => {
    if (!pinned.toggle({ name: stopName(stop, lang), kind: 'stop', id: stop.id, lat: stop.lat, lon: stop.lon }, pins)) {
      showSnackbar({ message: 'nearby.pinsFull' });
    }
    onPins(pinned.get());
  };

  const routesNear = (stopId: string) => routesAt(data.network, stopId).filter((r) => busFilter.shows(filter, r.operator));

  const idle = loc.status === 'idle';
  const off = loc.status === 'off';
  const searching = t(loc.status === 'unavailable' ? 'here.off' : 'locating');
  let body;
  if (off) body = null;
  else if (!near)
    body = !idle && (
      <p class="nearby-status" aria-live="polite">
        {searching}
      </p>
    );
  else if (!near.stops.length && near.nearest)
    body = (
      <EmptyState
        message={t('state.noStopNearby', {
          name: stopName(near.nearest.stop, lang),
          distance: distance(near.nearest.metres, lang),
        })}
        action={t('nearby.search')}
        onAction={onSearch}
      />
    );
  else
    body = (
      <>
        {loc.status !== 'fresh' && (
          <p class="nearby-status" aria-live="polite">
            {idle ? t('location.lastKnown') : searching}
          </p>
        )}
        {filter !== 'all' &&
          near.stops.every(({ stop }) => !routesNear(stop.id).length) && (
            <EmptyState
              message={t('filter.noStops', { operator: t(`operator.${filter}`) })}
              action={t('filter.showAll')}
              onAction={() => setFilter('all')}
            />
          )}
        <ul class="stop-cards">
          {near.stops.map(({ stop, metres }) => {
            const name = stopName(stop, lang);
            const routes = routesNear(stop.id);
            const stopHref = wide ? href({ name: 'nearby', params: { stop: stop.id } }) : targetOf('stop', stop.id);
            const open = allAt.includes(stop.id);
            const all = t('nearby.allRoutes', { n: number(routes.length, lang) });
            return (
              <li class="card stop-card" key={stop.id}>
                <div class="stop-card-head">
                  <a class="stop-card-link card-link" href={stopHref} aria-current={stop.id === selected ? 'true' : undefined}>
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
                  <button
                    class="icon-btn"
                    type="button"
                    aria-label={t('nearby.pin', { name })}
                    aria-pressed={pins.some((p) => p.kind === 'stop' && p.id === stop.id)}
                    onClick={() => togglePin(stop)}
                  >
                    <PushPin />
                  </button>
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
                          <button
                            class="btn-text all-routes"
                            type="button"
                            aria-expanded={open}
                            onClick={() => setAllAt(open ? allAt.filter((id) => id !== stop.id) : [...allAt, stop.id])}
                          >
                            {open ? t('nearby.fewerRoutes') : all}
                          </button>
                        )}
                      </li>
                    )}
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
      {!idle && !off && (
        <button class="fab nearby-fab" type="button" aria-label={t('nearby.locate')} onClick={loc.request}>
          <MyLocation />
        </button>
      )}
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
