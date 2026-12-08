import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { distance } from '../format';
import { getLang, t, type Lang } from '../i18n/t';
import { href, type Ref } from '../router';
import { walkMetres, type LatLon } from '../routing/geo';
import { search, type SearchKind } from '../routing/search';
import { recents } from '../storage';
import type { Stop } from '../types';
import { ArrowBack, Close, DirectionsBus, History, MyLocation, NearMe, Route as RouteIcon } from '../ui/icons';
import { RoutePlate } from '../ui/RoutePlate';
import { trapFocus } from '../ui/focusTrap';

const DEBOUNCE_MS = 80;

export const stopName = (s: Stop, lang: Lang): string => s.name[lang] || s.name.en;

export function labelOf(data: NetworkData, kind: SearchKind, id: string, lang: Lang): string | undefined {
  if (kind === 'stop') {
    const s = data.stopById.get(id);
    return s && stopName(s, lang);
  }
  if (kind === 'place') return data.network.places[+id]?.name;
  return data.routeById.get(id)?.number;
}

export const targetOf = (kind: SearchKind, id: string, from?: Ref): string =>
  kind === 'route' ? href({ name: 'route', params: { id } }) : href({ name: 'plan', params: { to: { kind, id }, from } });

function coordsOf(data: NetworkData, kind: SearchKind, id: string): LatLon | undefined {
  return kind === 'stop' ? data.stopById.get(id) : kind === 'place' ? data.network.places[+id] : undefined;
}

interface Item {
  kind: SearchKind;
  id: string;
}

const GROUPS: [SearchKind, string][] = [
  ['stop', 'search.stops'],
  ['place', 'search.places'],
  ['route', 'search.routes'],
];
const ICONS = { stop: DirectionsBus, place: NearMe, route: RouteIcon };

function outside(dialog: Element): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (let el = dialog; el.parentElement && el !== document.body; el = el.parentElement) {
    for (const other of el.parentElement.children) {
      if (other !== el && other instanceof HTMLElement && !other.inert) found.push(other);
    }
  }
  return found;
}

interface SearchViewProps {
  data: NetworkData;
  near?: LatLon;
  from?: Ref;
  onHere?: () => void;
  onClose: () => void;
}

export function SearchView({ data, near: nearOnOpen, from, onHere, onClose }: SearchViewProps) {
  const lang = getLang();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [saved] = useState(recents.get);
  const [near] = useState(nearOnOpen);
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    input.current?.focus();
    history.pushState({ search: true }, '');
    const background = outside(dialog.current!);
    const setInert = (inert: boolean) => background.forEach((el) => (el.inert = inert));
    setInert(true);
    const onPop = () => {
      setInert(false);
      closeRef.current();
    };
    addEventListener('popstate', onPop);
    const untrap = trapFocus(dialog.current!, () => history.back());
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('popstate', onPop);
      untrap();
      document.body.style.overflow = overflow;
      setInert(false);
    };
  }, []);

  useEffect(() => {
    const id = setTimeout(() => setQuery(text), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [text]);

  const results = useMemo<Item[]>(
    () => (query ? search(data.network.searchIndex, query, { near, coords: (k, id) => coordsOf(data, k, id) }) : []),
    [data, query, near],
  );

  const isRecent = (r: Item) => saved.some((s) => s.kind === r.kind && s.id === r.id);
  const recent: Item[] = query ? results.filter(isRecent) : saved.filter((s) => labelOf(data, s.kind, s.id, lang));
  const groups = GROUPS.map(([kind, title]) => [title, results.filter((r) => r.kind === kind && !isRecent(r))] as const);

  const close = () => history.back();
  const clear = () => {
    setText('');
    setQuery('');
    input.current?.focus();
  };
  const pick = ({ kind, id }: Item) => {
    recents.add({ kind, id, label: labelOf(data, kind, id, lang) || id });
    location.replace(targetOf(kind, id, from));
  };

  const supporting = ({ kind, id }: Item): string | undefined => {
    if (kind === 'route') {
      const r = data.routeById.get(id);
      const end = (sid: string) => labelOf(data, 'stop', sid, lang) || sid;
      return r && `${end(r.from)} → ${end(r.to)}`;
    }
    const at = coordsOf(data, kind, id);
    const away = near && at ? distance(walkMetres(near, at), lang) : undefined;
    const stopId = kind === 'place' ? data.network.places[+id]?.nearStopIds[0] : undefined;
    const by = stopId && t('search.near', { name: labelOf(data, 'stop', stopId, lang) || stopId });
    return [by, away].filter(Boolean).join(' · ') || undefined;
  };

  const row = (item: Item, Icon = ICONS[item.kind]) => {
    const label = labelOf(data, item.kind, item.id, lang);
    const more = supporting(item);
    return (
      <li key={item.kind + item.id}>
        <button class="list-item" type="button" onClick={() => pick(item)}>
          <Icon />
          <span class="list-item-text">
            {item.kind === 'route' && label ? <RoutePlate number={label} /> : label}
            {more && <span class="list-item-supporting">{more}</span>}
          </span>
        </button>
      </li>
    );
  };

  const section = (title: string, items: Item[], icon?: typeof History) =>
    items.length > 0 && (
      <section key={title} aria-label={t(title)}>
        <h2 class="list-header">{t(title)}</h2>
        <ul class="list">{items.map((i) => row(i, icon))}</ul>
      </section>
    );

  return (
    <div ref={dialog} class="search-view" role="dialog" aria-modal="true" aria-label={t('search.hint')}>
      <form
        class="search-view-bar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const first = recent[0] || groups.map(([, g]) => g[0]).find(Boolean);
          if (first) pick(first);
        }}
      >
        <div class="search-bar">
          <button class="icon-btn" type="button" aria-label={t('action.back')} onClick={close}>
            <ArrowBack />
          </button>
          <input
            ref={input}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellcheck={false}
            placeholder={t('search.hint')}
            aria-label={t('search.hint')}
            value={text}
            onInput={(e) => setText(e.currentTarget.value)}
          />
          {text && (
            <button class="icon-btn" type="button" aria-label={t('search.clear')} onClick={clear}>
              <Close />
            </button>
          )}
        </div>
      </form>
      <div class="search-results">
        <p class="visually-hidden" aria-live="polite">
          {query && t('search.count', { n: results.length })}
        </p>
        {onHere && !query && (
          <ul class="list">
            <li>
              <button
                class="list-item"
                type="button"
                onClick={() => {
                  onHere();
                  location.replace(href({ name: 'plan', params: {} }));
                }}
              >
                <MyLocation />
                <span class="list-item-text">
                  {t('plan.here')}
                  <span class="list-item-supporting">{t('location.onPhone')}</span>
                </span>
              </button>
            </li>
          </ul>
        )}
        {section('search.recent', recent, History)}
        {groups.map(([title, items]) => section(title, items))}
        {query && results.length === 0 && (
          <div class="empty search-empty">
            <p>{t('search.none')}</p>
            <button class="btn-text" type="button" onClick={clear}>
              {t('search.clear')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
