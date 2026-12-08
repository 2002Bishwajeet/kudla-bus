// Home: where am I, the 3 nearest stops and the buses that stop there (docs/SPEC.md → Nearby).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useNetwork, type NetworkData } from '../data';
import { distance, minutes, walkMinutes } from '../format';
import { getLang, t } from '../i18n/t';
import { nearby, routesAt, useLocation } from '../location';
import { href } from '../router';
import { pinned, recents } from '../storage';
import { DirectionsWalk, History, MyLocation, PushPin, Search } from '../ui/icons';
import { RoofEdge } from '../ui/RoofEdge';
import { labelOf, SearchView, stopName, targetOf } from './SearchView';

const ROUTE_CHIPS = 8;

export function Nearby() {
  const net = useNetwork();
  return net.status === 'ready' ? <NearbyScreen data={net.data} /> : null;
}

function NearbyScreen({ data }: { data: NetworkData }) {
  const lang = getLang();
  const loc = useLocation();
  const [searching, setSearching] = useState(false);
  const [pins, setPins] = useState(pinned.get);
  const [note, setNote] = useState('');
  const searchBar = useRef<HTMLButtonElement>(null);
  const near = useMemo(() => loc.fix && nearby(data.network, loc.fix), [data, loc.fix]);

  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(''), 4000);
    return () => clearTimeout(id);
  }, [note]);

  const openSearch = () => setSearching(true);
  const closeSearch = () => {
    setSearching(false);
    searchBar.current?.focus();
  };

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
      setNote(t('nearby.pinsFull'));
    }
    setPins(pinned.get());
  };

  const empty = (line: string) => (
    <div class="placeholder">
      <RoofEdge class="roof-field" />
      <p>{line}</p>
      <button class="btn" type="button" onClick={openSearch}>
        {t('nearby.search')}
      </button>
    </div>
  );

  let body;
  if (loc.status === 'off') body = empty(t('state.locationOff'));
  else if (!near)
    body = (
      <div class="placeholder">
        <RoofEdge class="roof-field" />
        <p role="status">{t('locating')}</p>
      </div>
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
          <p class="nearby-status" role="status">
            {t('locating')}
          </p>
        )}
        <ul class="stop-cards">
          {near.stops.map(({ stop, metres }) => {
            const name = stopName(stop, lang);
            const routes = routesAt(data.network, stop.id);
            const more = routes.length - ROUTE_CHIPS;
            return (
              <li class="card stop-card" key={stop.id}>
                <div class="stop-card-head">
                  <a class="stop-card-link" href={targetOf('stop', stop.id)}>
                    <h2 class="title-medium">{name}</h2>
                    <p class="stop-card-meta">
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
                  <ul class="chip-wrap" aria-label={t('nearby.routesAt', { name })}>
                    {routes.slice(0, ROUTE_CHIPS).map((r) => (
                      <li key={r.id}>
                        <a class="chip route-chip" href={href({ name: 'route', params: { id: r.id } })}>
                          {r.number}
                        </a>
                      </li>
                    ))}
                    {more > 0 && <li class="chip-more">{t('nearby.moreRoutes', { n: more })}</li>}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </>
    );

  return (
    <div class="nearby">
      <button class="search-bar" type="button" ref={searchBar} onClick={openSearch}>
        <Search />
        <span>{t('search.hint')}</span>
      </button>

      {shortcuts.length > 0 && (
        <ul class="chip-row" aria-label={t('nearby.shortcuts')}>
          {shortcuts.map((s) => (
            <li key={s.kind + s.id}>
              <a class="chip" href={targetOf(s.kind, s.id)}>
                {s.pin ? <PushPin /> : <History />}
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      )}

      {body}

      <button class={note ? 'fab nearby-fab lifted' : 'fab nearby-fab'} type="button" aria-label={t('nearby.locate')} onClick={loc.refresh}>
        <MyLocation />
      </button>
      {note && (
        <div class="snackbar" role="status">
          <span>{note}</span>
        </div>
      )}
      {searching && <SearchView data={data} near={loc.fix} onClose={closeSearch} />}
    </div>
  );
}
