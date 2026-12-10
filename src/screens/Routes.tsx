import { useRef, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { stopLabel } from '../names';
import { byConfirmed, isUnconfirmed, viaStops } from '../route-labels';
import { href } from '../router';
import { filterRoutes } from '../routes-filter';
import { busFilter } from '../storage';
import type { Route } from '../types';
import { EmptyState } from '../ui/EmptyState';
import { Close, Search } from '../ui/icons';
import { OperatorBadge } from '../ui/OperatorBadge';
import { OperatorFilter, useBusFilter } from '../ui/OperatorFilter';
import { RoutePlate } from '../ui/RoutePlate';

let lastQuery = '';

interface RouteListProps {
  routes: Route[];
  data: NetworkData;
  selected?: string;
  label?: string;
  back?: Set<string>;
}

export function RouteList({ routes, data, selected, label, back }: RouteListProps) {
  const lang = getLang();
  const via = viaStops(data.network.routes);
  return (
    <ul class="list route-list" aria-label={label}>
      {routes.map((r) => {
        const through = via.get(r.id);
        const [start, end] = back?.has(r.id) ? [r.to, r.from] : [r.from, r.to];
        return (
          <li key={r.id}>
            <a
              class="list-item"
              href={href({ name: 'route', params: { id: r.id } })}
              aria-current={r.id === selected ? 'true' : undefined}
            >
              <RoutePlate number={r.number} unconfirmed={isUnconfirmed(r)} />
              {r.operator === 'ksrtc' && <OperatorBadge operator={r.operator} />}
              <span class="list-item-text">
                {stopLabel(data, start, lang)} → {stopLabel(data, end, lang)}
                {through && <span class="list-item-supporting">{t('routes.via', { stop: stopLabel(data, through, lang) })}</span>}
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export function Routes({ data, selected }: { data: NetworkData; selected?: string }) {
  const [query, setQuery] = useState(lastQuery);
  const [filter, setFilter] = useBusFilter();
  const input = useRef<HTMLInputElement>(null);
  const matches = filterRoutes(data.network.routes, data.stopById, query);
  const list = matches.filter((r) => busFilter.shows(filter, r.operator));
  const { confirmed, unconfirmed } = byConfirmed(list);

  const update = (q: string) => {
    lastQuery = q;
    setQuery(q);
  };
  const clear = () => {
    update('');
    input.current?.focus();
  };
  const empty = (message: string, action: string, onAction: () => void) => (
    <div class="page">
      <EmptyState message={message} action={action} onAction={onAction} />
    </div>
  );

  return (
    <>
      <div class="screen-search search-bar" role="search" aria-label={t('routes.search')}>
        <Search />
        <input
          ref={input}
          type="search"
          value={query}
          onInput={(e) => update(e.currentTarget.value)}
          placeholder={t('routes.search')}
          aria-label={t('routes.search')}
          autocomplete="off"
          enterkeyhint="search"
        />
        {query && (
          <button class="icon-btn" type="button" aria-label={t('routes.clear')} onClick={clear}>
            <Close />
          </button>
        )}
      </div>
      <OperatorFilter value={filter} onChange={setFilter} />
      <p class="list-note">
        {t('notice.data')}
      </p>
      {list.length ? (
        <>
          {confirmed.length > 0 && <RouteList routes={confirmed} data={data} selected={selected} />}
          {unconfirmed.length > 0 && (
            <section aria-labelledby="routes-unconfirmed">
              <h2 id="routes-unconfirmed" class="list-header">
                {t('routes.unconfirmed')}
              </h2>
              <p class="list-note">{t('routes.unconfirmedNote')}</p>
              <RouteList routes={unconfirmed} data={data} selected={selected} label={t('routes.unconfirmed')} />
            </section>
          )}
        </>
      ) : matches.length ? (
        empty(t('filter.noRoutes', { operator: t(`operator.${filter}`) }), t('filter.showAll'), () => setFilter('all'))
      ) : (
        empty(t('routes.none', { q: query }), t('routes.clear'), clear)
      )}
    </>
  );
}
