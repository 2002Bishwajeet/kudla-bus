import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { hasRef, withCurrentIds, type NetworkData } from '../data';
import { distance } from '../format';
import { parseLocation, spotId } from '../geocode';
import { getLang, t } from '../i18n/t';
import { MapPick } from '../map/MapPick';
import { coordsOf, labelOf, pinName, stopLabel, targetOf } from '../names';
import { findNamed, isNamingLink, useLinkTarget } from '../online-search';
import { usePlaces } from '../places';
import { REPORTS_URL } from '../report-queue';
import { href, type Ref } from '../router';
import { walkMetres, type LatLon } from '../routing/geo';
import { searchAll, type SearchKind } from '../routing/search';
import { pinned, recents } from '../storage';
import { ArrowBack, Close, DirectionsBus, History, LocationOn, MyLocation, PushPin, Route as RouteIcon } from '../ui/icons';
import { ListRow } from '../ui/ListRow';
import { RoutePlate } from '../ui/RoutePlate';
import { trapFocus } from '../ui/focusTrap';
import { arrowStep } from '../ui/searchKeys';
import { useWide } from '../ui/TwoPane';
import { SearchBeyond } from './SearchBeyond';

const DEBOUNCE_MS = 80;
const FEW = 3;

export interface Item {
  kind: SearchKind;
  id: string;
  label?: string;
  detail?: string;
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
  const [pins] = useState<Item[]>(() => withCurrentIds(data, pinned.get()).map(({ kind, id, name }) => ({ kind, id, label: name })));
  const wide = useWide();
  const [near] = useState(nearOnOpen);
  const placesFile = usePlaces(data);
  const places = placesFile.status === 'ready' ? placesFile.data : undefined;
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [picking, setPicking] = useState(false);
  const pickingNow = useRef(picking);
  pickingNow.current = picking;

  useEffect(() => {
    history.pushState({ search: true }, '');
    const background = outside(dialog.current!);
    const setInert = (inert: boolean) => background.forEach((el) => (el.inert = inert));
    setInert(true);
    const onPop = () => {
      if (pickingNow.current) {
        setPicking(false);
        history.pushState({ search: true }, '');
        return;
      }
      setInert(false);
      closeRef.current();
    };
    addEventListener('popstate', onPop);
    // Mid view transition Chromium targets presses at <html>, not the scrim, so a press counts by where it lands.
    const outsidePanel = ({ clientX: x, clientY: y }: MouseEvent) => {
      const r = dialog.current!.getBoundingClientRect();
      return x < r.left || x > r.right || y < r.top || y > r.bottom;
    };
    let pressedOutside = false;
    const onPress = (e: PointerEvent) => (pressedOutside = outsidePanel(e));
    const onClick = (e: MouseEvent) => pressedOutside && outsidePanel(e) && history.back();
    addEventListener('pointerdown', onPress);
    addEventListener('click', onClick);
    const untrap = trapFocus(dialog.current!, () => (pickingNow.current ? setPicking(false) : history.back()));
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('popstate', onPop);
      removeEventListener('pointerdown', onPress);
      removeEventListener('click', onClick);
      untrap();
      document.body.style.overflow = overflow;
      setInert(false);
    };
  }, []);

  useEffect(() => {
    if (!picking) input.current?.focus();
  }, [picking]);

  useEffect(() => {
    const id = setTimeout(() => setQuery(text), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [text]);

  const findOffline = (q: string) => searchAll(data.network.searchIndex, places, q, { near, coords: (k, id) => coordsOf(data, k, id) });
  const results = useMemo<Item[]>(() => (query ? findOffline(query) : []), [data, query, near, places]);

  const few = results.length < FEW;
  const pasted = parseLocation(query);
  const linked = useLinkTarget(
    !pasted && isNamingLink(query) ? query : '',
    REPORTS_URL,
    (name, signal) => findNamed(name, findOffline, signal),
    (name) => type(name),
  );
  const spot: Item | undefined = pasted ? { kind: 'place', id: spotId(pasted) } : typeof linked === 'object' ? linked : undefined;

  const isRecent = (r: Item) => hasRef(saved, r);
  const known = (s: Item) => labelOf(data, s.kind, s.id, lang) || (s.kind === 'place' && !places);
  const pinnedNow: Item[] = wide && !query ? pins : [];
    const recent: Item[] = query ? results.filter(isRecent) : saved.filter((s) => known(s) && !hasRef(pinnedNow, s));
  const groups = GROUPS.map(([kind, title]) => [title, results.filter((r) => r.kind === kind && !isRecent(r))] as const);

  const close = () => history.back();
  const type = (value: string) => {
    setText(value);
    setQuery(value);
  };
  const clear = () => {
    type('');
    input.current?.focus();
  };
  const paste = async () => {
    try {
      type(await navigator.clipboard.readText());
    } catch {
      input.current?.select();
    }
  };
  const labelFor = (item: Item) => pinName(data, item, lang) || item.label;
  const pick = (item: Item) => {
    const { kind, id } = item;
    recents.add({ kind, id, label: labelFor(item) || id });
    location.replace(targetOf(kind, id, from));
  };
  const pickSpot = (at: LatLon) => {
    pickingNow.current = false;
    setPicking(false);
    pick({ kind: 'place', id: spotId(at) });
  };

  const supporting = ({ kind, id, detail }: Item): string | undefined => {
    if (kind === 'route') {
      const r = data.routeById.get(id);
      return r && `${stopLabel(data, r.from, lang)} → ${stopLabel(data, r.to, lang)}`;
    }
    const point = coordsOf(data, kind, id);
    const away = near && point ? distance(walkMetres(near, point), lang) : undefined;
    const place = kind === 'place' ? data.placeById.get(id) : undefined;
    const what = lang === 'en' && place?.kind && place.kind[0].toUpperCase() + place.kind.slice(1);
    const stopId = place?.nearStopIds[0];
    const by = stopId && t('search.near', { name: stopLabel(data, stopId, lang) });
    return [detail, what, by, away].filter(Boolean).join(' · ') || undefined;
  };

  const row = (item: Item, icon = ICONS[item.kind]) => {
    const label = labelFor(item);
    return (
      <ListRow
        key={item.kind + item.id}
        icon={icon}
        label={item.kind === 'route' && label ? <RoutePlate number={label} /> : label}
        note={supporting(item)}
        onClick={() => pick(item)}
      />
    );
  };

  const onArrow = (e: KeyboardEvent) => {
    if (picking) return;
    const rows = [...dialog.current!.querySelectorAll<HTMLElement>('.search-results .list-item')];
    const next = arrowStep(e.key, rows.indexOf(document.activeElement as HTMLElement), rows.length);
    if (next === undefined) return;
    e.preventDefault();
    (rows[next] ?? input.current)?.focus();
  };

  const section = (title: string, items: Item[], icon?: typeof History) =>
    items.length > 0 && (
      <section key={title} aria-label={t(title)}>
        <h2 class="list-header">{t(title)}</h2>
        <ul class="list">{items.map((i) => row(i, icon))}</ul>
      </section>
    );

  return (
    <div
      class="search-view"
    >
      <div
        ref={dialog}
        class={picking ? 'search-panel search-picking' : 'search-panel'}
        role="dialog"
        aria-modal="true"
        aria-label={t('search.hint')}
        onKeyDown={onArrow}
      >
        <form
          hidden={picking}
          class="search-view-bar"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            const first = spot ?? (query ? results[0] : (pinnedNow[0] ?? recent[0]));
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
            <button class="icon-btn" type="button" aria-label={t('search.clear')} onClick={clear}>
              <Close />
            </button>
          </div>
        </form>
        <div class="search-results" hidden={picking}>
          <p class="visually-hidden" aria-live="polite">
            {query && t('search.count', { n: results.length })}
          </p>
          {onHere && !query && (
            <ul class="list">
              <ListRow
                icon={MyLocation}
                label={t('plan.here')}
                note={t('location.onPhone')}
                onClick={() => {
                  onHere();
                  location.replace(href({ name: 'plan', params: {} }));
                }}
              />
            </ul>
          )}
          {spot && <ul class="list">{row(spot, LocationOn)}</ul>}
          {section('settings.pinned', pinnedNow, PushPin)}
          {section('search.recent', recent, History)}
          {groups.map(([title, items]) => section(title, items))}
          {query && few && !spot && (
            <SearchBeyond
              query={query}
              noneOffline={!results.length}
              link={typeof linked === 'string' ? linked : undefined}
              section={section}
              onPaste={paste}
              onMap={() => setPicking(true)}
            />
          )}
        </div>
        {picking && <MapPick onPick={pickSpot} onBack={() => setPicking(false)} />}
      </div>
    </div>
  );
}
