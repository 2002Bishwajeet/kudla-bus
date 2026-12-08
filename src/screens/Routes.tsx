import { useRef, useState } from 'preact/hooks';
import { stopName, type NetworkData } from '../data';
import { getLang, t } from '../i18n/t';
import { href } from '../router';
import { normalise } from '../routing/normalise';
import type { Operator, Route, Stop } from '../types';
import { Close, Search } from '../ui/icons';
import { RoofEdge } from '../ui/RoofEdge';

// Outlives the screen, so coming back from a route shows the same filtered list.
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

export function Routes({ data }: { data: NetworkData }) {
  const [query, setQuery] = useState(lastQuery);
  const input = useRef<HTMLInputElement>(null);
  const lang = getLang();
  const list = filterRoutes(data.network.routes, data.stopById, query);

  const update = (q: string) => {
    lastQuery = q;
    setQuery(q);
  };
  const clear = () => {
    update('');
    input.current?.focus();
  };

  return (
    <>
      <div class="screen-search search-bar" role="search">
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
      {list.length ? (
        <ul class="list">
          {list.map((r) => (
            <li key={r.id}>
              <a class="list-item" href={href({ name: 'route', params: { id: r.id } })}>
                <span class="route-number">{r.number}</span>
                <span class="list-item-text">
                  {stopName(data.stopById.get(r.from), lang)} → {stopName(data.stopById.get(r.to), lang)}
                </span>
                <OperatorBadge operator={r.operator} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <div class="placeholder">
          <RoofEdge class="roof-field" />
          <p>{t('routes.none', { q: query })}</p>
          <button class="btn" type="button" onClick={clear}>
            {t('routes.clear')}
          </button>
        </div>
      )}
    </>
  );
}
