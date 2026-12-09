import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { withCurrentIds, type NetworkData } from '../data';
import { distance } from '../format';
import { getLang, t } from '../i18n/t';
import { coordsOf, labelOf, stopLabel, targetOf } from '../names';
import { usePlaces } from '../places';
import { href, type Ref } from '../router';
import { walkMetres, type LatLon } from '../routing/geo';
import { searchAll, type SearchKind } from '../routing/search';
import { recents } from '../storage';
import { ArrowBack, Close, DirectionsBus, History, LocationOn, MyLocation, Route as RouteIcon } from '../ui/icons';
import { RoutePlate } from '../ui/RoutePlate';
import { trapFocus } from '../ui/focusTrap';

const DEBOUNCE_MS = 80;

interface Item {
  kind: SearchKind;
  id: string;
  label?: string;
}

const GROUPS: [SearchKind, string][] = [
  ['stop', 'search.stops'],
  ['place', 'search.places'],
  ['route', 'search.routes'],
];
const ICONS = { stop: DirectionsBus, place: LocationOn, route: RouteIcon };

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
  const [saved] = useState(() => withCurrentIds(data, recents.get()));
  const [near] = useState(nearOnOpen);
  const placesFile = usePlaces(data);
  const places = placesFile.status === 'ready' ? placesFile.data : undefined;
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
    () => (query ? searchAll(data.network.searchIndex, places, query, { near, coords: (k, id) => coordsOf(data, k, id) }) : []),
    [data, query, near, places],
  );

  const isRecent = (r: Item) => saved.some((s) => s.kind === r.kind && s.id === r.id);
  const known = (s: Item) => labelOf(data, s.kind, s.id, lang) || (s.kind === 'place' && !places);
  const recent: Item[] = query ? results.filter(isRecent) : saved.filter(known);
  const groups = GROUPS.map(([kind, title]) => [title, results.filter((r) => r.kind === kind && !isRecent(r))] as const);

  const close = () => history.back();
  const clear = () => {
    setText('');
    setQuery('');
    input.current?.focus();
  };
  const labelFor = (item: Item) => labelOf(data, item.kind, item.id, lang) || item.label;
  const pick = (item: Item) => {
    const { kind, id } = item;
    recents.add({ kind, id, label: labelFor(item) || id });
    location.replace(targetOf(kind, id, from));
  };

  const supporting = ({ kind, id }: Item): string | undefined => {
    if (kind === 'route') {
      const r = data.routeById.get(id);
      return r && `${stopLabel(data, r.from, lang)} → ${stopLabel(data, r.to, lang)}`;
    }
    const at = coordsOf(data, kind, id);
    const away = near && at ? distance(walkMetres(near, at), lang) : undefined;
    const place = kind === 'place' ? data.placeById.get(id) : undefined;
    const what = lang === 'en' && place?.kind && place.kind[0].toUpperCase() + place.kind.slice(1);
    const stopId = place?.nearStopIds[0];
    const by = stopId && t('search.near', { name: stopLabel(data, stopId, lang) });
    return [what, by, away].filter(Boolean).join(' · ') || undefined;
  };

  const row = (item: Item, Icon = ICONS[item.kind]) => {
    const label = labelFor(item);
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
