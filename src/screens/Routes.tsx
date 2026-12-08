import { useRef, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { href } from '../router';
import { normalise } from '../routing/normalise';
import { busFilter } from '../storage';
import type { Operator, Route, Stop } from '../types';
import { Close, Search } from '../ui/icons';
import { OperatorFilter, useBusFilter } from '../ui/OperatorFilter';
import { DataNotice } from '../ui/Report';
import { RoutePlate } from '../ui/RoutePlate';
import { labelOf } from './SearchView';

let lastQuery = '';

const byNumber = (a: Route, b: Route) => a.number.localeCompare(b.number, 'en', { numeric: true });

const atWordStart = (name: string, q: string) => ` ${normalise(name)}`.includes(` ${q}`);

/** Routes whose number starts with the query, then routes calling at a stop whose name does. */
export function filterRoutes(routes: Route[], stopById: Map<string, Stop>, query: string): Route[] {
  const sorted = routes.slice().sort(byNumber);
  const q = normalise(query);
  if (!q) return sorted;
  const stops = new Set<string>();
  stopById.forEach((s) => {
    if ([s.name.en, s.name.kn, s.name.hi, ...s.aliases].some((n) => n && atWordStart(n, q))) stops.add(s.id);
  });
  const byNum: Route[] = [];
  const byStop: Route[] = [];
  for (const r of sorted) {
    if (normalise(r.number).startsWith(q)) byNum.push(r);
    else if (r.stopIds.some((id) => stops.has(id))) byStop.push(r);
  }
  return byNum.concat(byStop);
}

export const OperatorBadge = ({ operator }: { operator: Operator }) => (
  <span class={`badge badge-${operator}`}>{t(`operator.${operator}`)}</span>
);

interface RouteListProps {
  routes: Route[];
  data: NetworkData;
  selected?: string;
  label?: string;
}

export function RouteList({ routes, data, selected, label }: RouteListProps) {
  const lang = getLang();
  const end = (stopId: string) => labelOf(data, 'stop', stopId, lang) || stopId;
  return (
    <ul class="list" aria-label={label}>
      {routes.map((r) => (
        <li key={r.id}>
          <a
            class="list-item"
            href={href({ name: 'route', params: { id: r.id } })}
            aria-current={r.id === selected ? 'true' : undefined}
          >
            <RoutePlate number={r.number} />
            <span class="list-item-text">
              {end(r.from)} → {end(r.to)}
            </span>
            <OperatorBadge operator={r.operator} />
          </a>
        </li>
      ))}
    </ul>
  );
}

export function Routes({ data, selected }: { data: NetworkData; selected?: string }) {
  const [query, setQuery] = useState(lastQuery);
  const [filter, setFilter] = useBusFilter();
  const input = useRef<HTMLInputElement>(null);
  const matches = filterRoutes(data.network.routes, data.stopById, query);
  const list = matches.filter((r) => busFilter.shows(filter, r.operator));

  const update = (q: string) => {
    lastQuery = q;
    setQuery(q);
  };
  const clear = () => {
    update('');
    input.current?.focus();
  };
  const empty = (line: string, action: string, onAction: () => void) => (
    <div class="page">
      <div class="card empty">
        <p>{line}</p>
        <button class="btn" type="button" onClick={onAction}>
          {action}
        </button>
      </div>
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
        <DataNotice version={data.network.version} />
      </p>
      {list.length ? (
        <RouteList routes={list} data={data} selected={selected} />
      ) : matches.length ? (
        empty(t('filter.noRoutes', { operator: t(`operator.${filter}`) }), t('filter.showAll'), () => setFilter('all'))
      ) : (
        empty(t('routes.none', { q: query }), t('routes.clear'), clear)
      )}
    </>
  );
}
