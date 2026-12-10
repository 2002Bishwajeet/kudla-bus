import { useEffect, useRef, useState } from 'preact/hooks';
import { currentId, currentTripKey, placeOf, useNetwork, type NetworkData } from '../data';
import { number } from '../format';
import { haptic } from '../haptics';
import { getLang, t } from '../i18n/t';
import { askOnNextScreen, liveFix, useLocation, type LocationState } from '../location';
import { mapsLink } from '../maps-link';
import { labelOf, pinName } from '../names';
import { usePlaces } from '../places';
import { href, parseRoute, useRoute, type Ref } from '../router';
import { planTrip } from '../routing/client';
import type { Endpoint, TripOption } from '../routing/plan';
import { pinned, recents, type Pinned } from '../storage';
import { rides, startTrip } from '../trip';
import type { Operator } from '../types';
import { EmptyState } from '../ui/EmptyState';
import { PushPin, SwapVert } from '../ui/icons';
import { Loading } from '../ui/Loading';
import { OperatorFilter, useBusFilter } from '../ui/OperatorFilter';
import { TripCard, WalkCard } from '../ui/TripCard';
import { TwoPane } from '../ui/TwoPane';
import { walkEnds } from '../walk-ends';
import { SearchView } from './SearchView';
import { TripStops } from './TripStops';

interface Ends {
  from?: Ref;
  to?: Ref;
}

const refKey = (r?: { kind: string; id: string }) => (r ? `${r.kind}:${r.id}` : 'here');
const planHref = (ends: Ends & { trip?: string }) => href({ name: 'plan', params: ends });
const NO_FIX: Record<LocationState['status'], string> = {
  idle: 'plan.pickHere',
  locating: 'locating',
  fresh: 'locating',
  unavailable: 'here.off',
  off: 'state.locationOff',
};
const OTHER: Record<Operator, Operator> = { private: 'ksrtc', ksrtc: 'private' };
const tripKey = (o: TripOption) => o.legs.flatMap((l) => (l.kind === 'ride' ? [l.routeId] : [])).join('>') || 'walk';

let persistAsked = false;
function persistStorageOnce() {
  if (persistAsked) return;
  persistAsked = true;
  navigator.storage?.persist?.().catch(() => {});
}

interface PlanProps {
  wide: boolean;
  pins: Pinned[];
  onPins: (pins: Pinned[]) => void;
}

export function Plan(props: PlanProps) {
  const net = useNetwork();
  return net.status === 'ready' ? <PlanScreen data={net.data} {...props} /> : null;
}

function PlanScreen({ data, wide, pins, onPins }: PlanProps & { data: NetworkData }) {
  const lang = getLang();
  const route = useRoute();
  const loc = useLocation();
  const [searching, setSearching] = useState<keyof Ends>();
  const [pinsFullAt, setPinsFullAt] = useState('');
  const [result, setResult] = useState<{ refs: string; options?: TripOption[]; others?: number }>();
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useBusFilter();
  const fields = { from: useRef<HTMLButtonElement>(null), to: useRef<HTMLButtonElement>(null) };

  const name = (r: Ref) => labelOf(data, r.kind, r.id, lang);
  const known = (r?: Ref): Ref | undefined => {
    const id = r && currentId(data, r.kind, r.id);
    return r && id ? { kind: r.kind, id } : undefined;
  };
  const params = route.name === 'plan' ? route.params : {};
  const placesWanted = [params.from, params.to].some((r) => r?.kind === 'place' && !currentId(data, 'place', r.id));
  const places = usePlaces(data, placesWanted);
  const ends: Ends = { from: known(params.from), to: known(params.to) };
  const trip = params.trip && currentTripKey(data, params.trip);
  const dest = ends.to;
  const chosen = !!(ends.from || dest);
  const idle = loc.status === 'idle';
  const toName = dest ? name(dest)! : '';
  const fromName = ends.from ? name(ends.from)! : t('plan.here');

  const fix = liveFix(loc);
  const point = (r: Ref): Endpoint => (r.kind === 'stop' ? { stopId: r.id } : placeOf(data, r.id)!);
  const from = ends.from ? point(ends.from) : fix;
  const to = dest && point(dest);
  const refs = `${refKey(ends.from)}>${refKey(dest)}|${filter}`;
  const near = !ends.from && fix ? `${fix.lat.toFixed(3)},${fix.lon.toFixed(3)}` : '';

  useEffect(() => {
    if (!from || !to) return;
    let live = true;
    const operator = filter === 'all' ? undefined : filter;
    planTrip(from, to, operator)
      .then(async (options) => {
        const others = !options.length && operator ? (await planTrip(from, to, OTHER[operator])).length : 0;
        return { refs, options, others };
      })
      .then(
        (found) => {
          if (!live) return;
          setResult(found);
          if (found.options.length) persistStorageOnce();
        },
        () => live && setResult({ refs }),
      );
    return () => {
      live = false;
    };
  }, [refs, near, attempt]);

  const toId = dest && refKey(dest);
  useEffect(() => {
    if (dest) recents.add({ ...dest, label: toName });
  }, [toId]);

  const pin = dest && pins.find((p) => refKey(p) === toId);
  const togglePin = (r: Ref) => {
    haptic();
    const at = r.kind === 'stop' ? data.stopById.get(r.id)! : placeOf(data, r.id)!;
    if (!pinned.toggle({ name: pinName(data, r, lang)!, kind: r.kind, id: r.id, lat: at.lat, lon: at.lon }, pins)) setPinsFullAt(refKey(r));
    onPins(pinned.get());
  };

  const closeSearch = () => {
    if (!searching) return;
    // A pick in SearchView navigates to #/plan?to=<pick>. Its popstate runs this before the hashchange
    // reaches the router, so the URL can still be rewritten to set the end being searched.
    const picked = parseRoute(location.hash);
    if (picked.name === 'plan' && href(picked) !== href(route)) {
      history.replaceState(history.state, '', planHref({ ...ends, [searching]: picked.params.to }));
    }
    setSearching(undefined);
    fields[searching].current?.focus();
  };
  const swap = () => {
    haptic();
    location.replace(planHref({ from: dest, to: ends.from }));
  };
  const retry = () => {
    setResult(undefined);
    setAttempt((n) => n + 1);
  };

  const emptyState = (message: string, action: string, onAction: () => void) => (
    <EmptyState message={message} action={action} onAction={onAction} status />
  );

  const current = result && result.refs === refs ? result : undefined;
  const options = current?.options;
  const firstRide = options?.find((o) => rides(o).length > 0);
  const action = (primary: boolean) => (primary ? 'btn trip-start' : 'btn-secondary trip-start');
  const start = (o: TripOption, primary: boolean) => (
    <button
      class={action(primary)}
      type="button"
      onClick={() => {
        haptic();
        startTrip(o).then(() => {
          askOnNextScreen();
          location.hash = href({ name: 'trip', params: {} });
        });
      }}
    >
      {t('trip.start')}
    </button>
  );
  const card = (o: TripOption, primary: boolean, select?: { href: string; current: boolean }) => {
    if (rides(o).length)
      return (
        <TripCard option={o} data={data} fromName={fromName} toName={toName} select={select} inPane={wide && !select}>
          {start(o, primary)}
          {idle && (primary || o === firstRide) && <p class="plan-note">{t('plan.alertNote')}</p>}
        </TripCard>
      );
    const walk = walkEnds(data, { ...ends, to: dest! });
    return (
      <WalkCard metres={o.walkMetres} from={walk.from} to={walk.to} select={select} inPane={wide && !select}>
        <a class={action(primary)} href={mapsLink(walk.to, 'directions', walk.from)!} target="_blank" rel="noopener">
          {t('plan.walkDirections')}
        </a>
      </WalkCard>
    );
  };
  let body;
  if (placesWanted && places.status === 'loading') body = <Loading />;
  else if (placesWanted && places.status === 'error') body = emptyState(t('state.offlineFirst'), t('action.retry'), places.retry);
  else if (!to) body = emptyState(t('plan.pickTo'), t('nearby.search'), () => setSearching('to'));
  else if (!from) body = emptyState(t(NO_FIX[loc.status]), t('nearby.search'), () => setSearching('from'));
  else if (!current) body = <Loading />;
  else if (!options) body = emptyState(t('state.offlineFirst'), t('action.retry'), retry);
  else if (!options.length && filter !== 'all') {
    const others = current.others!;
    const key = others === 0 ? 'filter.noTrip' : others === 1 ? 'filter.otherTrip' : 'filter.otherTrips';
    const message = t(key, { operator: t(`operator.${filter}`), other: t(`operator.${OTHER[filter]}`), n: number(others, lang) });
    body = emptyState(message, t('filter.showAll'), () => setFilter('all'));
  } else if (!options.length) body = emptyState(t('state.noRoute'), t('plan.changeTo'), () => setSearching('to'));
  else {
    const confirmed = options.filter((o) => !o.unconfirmed);
    const unconfirmed = options.filter((o) => o.unconfirmed);
    const [primary] = [...confirmed, ...unconfirmed];
    const cards = (list: TripOption[]) =>
      list.length > 0 && (
        <ol class="trip-cards">
          {list.map((o) => (
            <li key={tripKey(o)}>
              {card(
                o,
                o === primary,
                wide ? { href: planHref({ ...ends, trip: tripKey(o) }), current: tripKey(o) === trip } : undefined,
              )}
            </li>
          ))}
        </ol>
      );
    body = (
      <section aria-labelledby="plan-options">
        <h2 id="plan-options" class="visually-hidden">
          {t('plan.options')}
        </h2>
        {cards(confirmed)}
        {unconfirmed.length > 0 && (
          <>
            <h3 class="list-header plan-unconfirmed">{t('plan.unconfirmed')}</h3>
            {cards(unconfirmed)}
          </>
        )}
        <p class="plan-note">
          {t('notice.data')}
        </p>
      </section>
    );
  }

  const page = (
    <div class="page">
      <div class="card plan-ends">
        <div class="plan-end">
          <button class="list-item" type="button" ref={fields.from} onClick={() => setSearching('from')}>
            <span class="card-meta plan-end-label">{t('plan.from')}</span>{' '}
            <span class={ends.from || !idle ? 'list-item-text plan-end-value' : 'list-item-text plan-end-hint'}>
              {ends.from ? name(ends.from) : t(idle ? 'plan.whereFrom' : 'plan.here')}
            </span>
          </button>
        </div>
        <div class="plan-end">
          <button class="list-item" type="button" ref={fields.to} onClick={() => setSearching('to')}>
            <span class="card-meta plan-end-label">{t('plan.to')}</span>{' '}
            <span class={toName ? 'list-item-text plan-end-value' : 'list-item-text plan-end-hint'}>
              {toName || t('plan.whereTo')}
            </span>
          </button>
          {dest && (
            <button
              class="icon-btn"
              type="button"
              aria-label={t('nearby.pin', { name: toName })}
              aria-pressed={!!pin}
              onClick={() => togglePin(dest)}
            >
              <PushPin />
            </button>
          )}
        </div>
        <button class="icon-btn plan-swap" type="button" aria-label={t('plan.swap')} disabled={!chosen} onClick={swap}>
          <SwapVert />
        </button>
      </div>

      {pinsFullAt === toId && (
        <p class="plan-note" role="status">
          {t('nearby.pinsFull')}
        </p>
      )}
      {!ends.from && from && to && (loc.status === 'locating' || loc.status === 'unavailable') && (
        <p class="plan-note" role="status">
          {t(NO_FIX[loc.status])}
        </p>
      )}
      <OperatorFilter value={filter} onChange={setFilter} />
      <p class="visually-hidden" aria-live="polite">
        {options?.length ? t('plan.count', { n: options.length }) : ''}
      </p>
      {body}
    </div>
  );
  const picked = from && to ? options?.find((o) => tripKey(o) === trip) : undefined;

  return (
    <>
      {wide ? (
        <TwoPane
          title={t('page.plan')}
          list={page}
          detail={
            picked && (
              <>
                {card(picked, true)}
                {rides(picked).length > 0 && (
                  <section class="card" aria-labelledby="plan-stops">
                    <h3 id="plan-stops" class="card-title">
                      {t('route.stops')}
                    </h3>
                    <TripStops option={picked} data={data} />
                  </section>
                )}
              </>
            )
          }
          selected={trip}
          empty={t('pane.trip')}
        />
      ) : (
        page
      )}
      {searching && (
        <SearchView data={data} near={fix} onHere={searching === 'from' ? loc.request : undefined} onClose={closeSearch} />
      )}
    </>
  );
}
