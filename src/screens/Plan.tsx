import { useEffect, useRef, useState } from 'preact/hooks';
import { useNetwork, type NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { askOnNextScreen, liveFix, useLocation } from '../location';
import { mapsLink } from '../maps-link';
import { href, parseRoute, useRoute, type Ref } from '../router';
import { planTrip } from '../routing/client';
import type { LatLon } from '../routing/geo';
import type { Endpoint, TripOption } from '../routing/plan';
import { pinned, recents, type Pinned } from '../storage';
import { rides, startTrip } from '../trip';
import type { Stop } from '../types';
import { PushPin, SwapVert } from '../ui/icons';
import { Loading } from '../ui/Loading';
import { OperatorFilter, useBusFilter } from '../ui/OperatorFilter';
import { TripCard, WalkCard } from '../ui/TripCard';
import { TwoPane } from '../ui/TwoPane';
import { labelOf, SearchView } from './SearchView';

interface Ends {
  from?: Ref;
  to?: Ref;
}

const refKey = (r?: { kind: string; id: string }) => (r ? `${r.kind}:${r.id}` : 'here');
const planHref = (ends: Ends & { trip?: string }) => href({ name: 'plan', params: ends });
const tripKey = (o: TripOption) => o.legs.flatMap((l) => (l.kind === 'ride' ? [l.routeId] : [])).join('>') || 'walk';
const spot = (id: string, label: string, at: LatLon): Stop => ({ id, name: { en: label }, lat: at.lat, lon: at.lon, aliases: [] });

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
  const [result, setResult] = useState<{ refs: string; options?: TripOption[] }>();
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useBusFilter();
  const fields = { from: useRef<HTMLButtonElement>(null), to: useRef<HTMLButtonElement>(null) };

  const name = (r: Ref) => labelOf(data, r.kind, r.id, lang);
  const known = (r?: Ref) => (r && name(r) ? r : undefined);
  const params = route.name === 'plan' ? route.params : {};
  const ends: Ends = { from: known(params.from), to: known(params.to) };
  const dest = ends.to;
  const chosen = !!(ends.from || dest);
  const hereEnd: keyof Ends | undefined = !ends.from ? 'from' : !dest ? 'to' : undefined;
  const idle = loc.status === 'idle';
  const toName = dest ? name(dest)! : hereEnd === 'to' && !idle ? t('plan.here') : '';

  const fix = liveFix(loc);
  const point = (r: Ref): Endpoint => (r.kind === 'stop' ? { stopId: r.id } : data.network.places[+r.id]);
  const from = ends.from ? point(ends.from) : fix;
  const to = dest ? point(dest) : hereEnd === 'to' ? fix : undefined;
  const refs = `${refKey(ends.from)}>${refKey(dest)}|${filter}`;
  const near = hereEnd && fix ? `${fix.lat.toFixed(3)},${fix.lon.toFixed(3)}` : '';

  useEffect(() => {
    if (!from || !to) return;
    let live = true;
    planTrip(from, to, filter === 'all' ? undefined : filter).then(
      (options) => {
        if (!live) return;
        setResult({ refs, options });
        if (options.length) persistStorageOnce();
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
    const at = r.kind === 'stop' ? data.stopById.get(r.id)! : data.network.places[+r.id];
    if (pin) pinned.remove(pin.name);
    else if (!pinned.add({ name: toName, kind: r.kind, id: r.id, lat: at.lat, lon: at.lon })) setPinsFullAt(refKey(r));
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
  const swap = () => location.replace(planHref({ from: dest, to: ends.from }));
  const retry = () => {
    setResult(undefined);
    setAttempt((n) => n + 1);
  };

  const emptyState = (line: string, action: string, onAction: () => void) => (
    <div class="card empty">
      <p role="status">{line}</p>
      <button class="btn" type="button" onClick={onAction}>
        {action}
      </button>
    </div>
  );

  const current = result && result.refs === refs ? result : undefined;
  const options = current?.options;
  const action = (primary: boolean) => (primary ? 'btn trip-start' : 'btn-secondary trip-start');
  const start = (o: TripOption, primary: boolean) => (
    <button
      class={action(primary)}
      type="button"
      onClick={() =>
        startTrip(o).then(() => {
          askOnNextScreen();
          location.hash = href({ name: 'trip', params: {} });
        })
      }
    >
      {t('trip.start')}
    </button>
  );
  const endStop = (r: Ref): Stop =>
    r.kind === 'stop' ? data.stopById.get(r.id)! : spot(refKey(r), name(r)!, data.network.places[+r.id]);
  const card = (o: TripOption, primary: boolean, select?: { href: string; current: boolean }) => {
    if (rides(o).length)
      return (
        <TripCard option={o} data={data} toName={toName} select={select}>
          {start(o, primary)}
        </TripCard>
      );
    const walkFrom = ends.from && endStop(ends.from);
    const walkTo = dest ? endStop(dest) : spot('here', toName, fix!);
    return (
      <WalkCard metres={o.walkMetres} from={walkFrom} to={walkTo} select={select}>
        <a class={action(primary)} href={mapsLink(walkTo, 'directions', walkFrom)!} target="_blank" rel="noopener">
          {t('plan.walkDirections')}
        </a>
      </WalkCard>
    );
  };
  const noFix = t(idle ? 'plan.pickHere' : loc.status === 'off' ? 'state.locationOff' : 'locating');
  let body;
  if (!chosen) body = emptyState(t('plan.pickTo'), t('nearby.search'), () => setSearching('to'));
  else if (!from || !to) body = emptyState(noFix, t('nearby.search'), () => setSearching(hereEnd));
  else if (!current) body = <Loading />;
  else if (!options) body = emptyState(t('state.offlineFirst'), t('action.retry'), retry);
  else if (!options.length && filter !== 'all')
    body = emptyState(t('filter.noTrip', { operator: t(`operator.${filter}`) }), t('filter.showAll'), () => setFilter('all'));
  else if (!options.length) body = emptyState(t('state.noRoute'), t('plan.changeTo'), () => setSearching('to'));
  else
    body = (
      <section aria-labelledby="plan-options">
        <h2 id="plan-options" class="title">
          {t('plan.options')}
        </h2>
        <p class="plan-note">{t('plan.estimates')}</p>
        {idle && <p class="plan-note">{t('plan.alertNote')}</p>}
        <ol class="trip-cards">
          {options.map((o) => (
            <li key={tripKey(o)}>
              {card(
                o,
                o === options[0],
                wide ? { href: planHref({ ...ends, trip: tripKey(o) }), current: tripKey(o) === params.trip } : undefined,
              )}
            </li>
          ))}
        </ol>
      </section>
    );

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
      {hereEnd && from && to && loc.status === 'locating' && (
        <p class="plan-note" role="status">
          {t('locating')}
        </p>
      )}
      <OperatorFilter value={filter} onChange={setFilter} />
      <p class="visually-hidden" aria-live="polite">
        {options?.length ? t('plan.count', { n: options.length }) : ''}
      </p>
      {body}
    </div>
  );
  const picked = from && to ? options?.find((o) => tripKey(o) === params.trip) : undefined;

  return (
    <>
      {wide ? (
        <TwoPane
          list={page}
          detail={picked && card(picked, true)}
          selected={params.trip}
          empty={t('pane.trip')}
        />
      ) : (
        page
      )}
      {searching && <SearchView data={data} near={fix} onHere={loc.request} onClose={closeSearch} />}
    </>
  );
}
