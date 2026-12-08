import type { VNode } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { distance, minutes, walkMinutes } from '../format';
import { getLang, t } from '../i18n/t';
import { nearby, routesAt, useLocation } from '../location';
import { stopAnswer } from '../map/answer';
import { ShowMap } from '../map/ShowMap';
import { href } from '../router';
import { busFilter, pinned, recents } from '../storage';
import { IosBanner } from '../ui/Banner';
import { DirectionsWalk, History, MyLocation, PushPin } from '../ui/icons';
import { MapsLink } from '../ui/MapsLink';
import { useBusFilter } from '../ui/OperatorFilter';
import { RoutePlate } from '../ui/RoutePlate';
import { showSnackbar } from '../ui/Snackbar';
import { Rail, type RailProps } from '../ui/Rail';
import { TwoPane } from '../ui/TwoPane';
import { labelOf, stopName, targetOf } from './SearchView';
import { StopDetail } from './StopDetail';

const ROUTE_PLATES = 8;

interface NearbyProps {
  data: NetworkData;
  rail: RailProps;
  search: VNode;
  onSearch: () => void;
  selected?: string;
}

export function Nearby({ data, rail, search, onSearch, selected }: NearbyProps) {
  const lang = getLang();
  const loc = useLocation();
  const [pins, setPins] = useState(pinned.get);
  const [filter, setFilter] = useBusFilter();
  const near = useMemo(() => loc.fix && nearby(data.network, loc.fix), [data, loc.fix]);

  const shortcuts = [
    ...pins.map((p) => ({ ...p, label: p.name, pin: true })),
    ...recents
      .get()
      .filter((r) => !pins.some((p) => p.kind === r.kind && p.id === r.id))
      .map((r) => ({ ...r, label: labelOf(data, r.kind, r.id, lang) || r.label, pin: false })),
  ];

  const togglePin = (id: string) => {
    const stop = data.stopById.get(id)!;
    const pin = pins.find((p) => p.kind === 'stop' && p.id === id);
    if (pin) pinned.remove(pin.name);
    else if (!pinned.add({ name: stopName(stop, lang), kind: 'stop', id, lat: stop.lat, lon: stop.lon })) {
      showSnackbar({ message: 'nearby.pinsFull' });
    }
    setPins(pinned.get());
  };

  const empty = (line: string, action = t('nearby.search'), onAction = onSearch) => (
    <div class="card empty">
      <p>{line}</p>
      <button class="btn" type="button" onClick={onAction}>
        {action}
      </button>
    </div>
  );
  const routesNear = (stopId: string) => routesAt(data.network, stopId).filter((r) => busFilter.shows(filter, r.operator));

  let body;
  if (loc.status === 'off') body = empty(t('state.locationOff'));
  else if (!near)
    body = (
      <p class="nearby-status" aria-live="polite">
        {t('locating')}
      </p>
    );
  else if (!near.stops.length && near.nearest)
    body = empty(
      t('state.noStopNearby', {
        name: stopName(near.nearest.stop, lang),
        distance: distance(near.nearest.metres, lang),
      }),
    );
  else
    body = (
      <>
        {loc.status === 'locating' && (
          <p class="nearby-status" aria-live="polite">
            {t('locating')}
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
                    href={rail.wide ? href({ name: 'nearby', params: { stop: stop.id } }) : targetOf('stop', stop.id)}
                    aria-current={stop.id === selected ? 'true' : undefined}
                  >
                    <h2 class="card-title">{name}</h2>
                    <p class="card-meta stop-card-meta">
                      {distance(metres, lang)}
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
    <>
      <IosBanner />
      <div class="page nearby">{body}</div>
      <button class="fab nearby-fab" type="button" aria-label={t('nearby.locate')} onClick={loc.refresh}>
        <MyLocation />
      </button>
    </>
  );
  const picked = selected ? data.stopById.get(selected) : undefined;

  return (
    <>
      <Rail {...rail}>
        {search}
        {shortcuts.length > 0 && (
          <ul class="chip-row" aria-label={t('nearby.shortcuts')}>
            {shortcuts.map((s) => (
              <li key={s.kind + s.id}>
                {s.kind === 'route' ? (
                  <a class="plate-link" href={targetOf(s.kind, s.id)}>
                    <RoutePlate number={s.label} />
                  </a>
                ) : (
                  <a class="chip" href={targetOf(s.kind, s.id)}>
                    {s.pin ? <PushPin /> : <History />}
                    {s.label}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </Rail>

      <main class="shell-main">
        {rail.wide ? (
          <TwoPane
            list={list}
            detail={picked && <StopDetail stop={picked} routes={routesNear(picked.id)} data={data} />}
            selected={selected}
            empty={t('pane.stop')}
          />
        ) : (
          list
        )}
      </main>
    </>
  );
}
