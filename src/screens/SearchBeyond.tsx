import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { isShortLink, spotId } from '../geocode';
import { t } from '../i18n/t';
import { useMapReachable } from '../map/ShowMap';
import { mapSupported } from '../map/support';
import { useOnlineSearch } from '../online-search';
import { ContentPaste, LocationOn, MapIcon, Search } from '../ui/icons';
import { useOnline } from '../ui/Report';
import type { Item } from './SearchView';

type Icon = typeof Search;

interface SearchRowProps {
  icon: Icon;
  label: ComponentChildren;
  note?: string;
  onClick: () => void;
}

export const SearchRow = ({ icon: Icon, label, note, onClick }: SearchRowProps) => (
  <li>
    <button class="list-item" type="button" onClick={onClick}>
      <Icon />
      <span class="list-item-text">
        {label}
        {note && <span class="list-item-supporting">{note}</span>}
      </span>
    </button>
  </li>
);

interface SearchBeyondProps {
  query: string;
  noneOffline: boolean;
  link?: 'reading' | 'failed';
  section: (title: string, items: Item[], icon?: Icon) => ComponentChildren;
  onPaste: () => void;
  onMap: () => void;
}

/** What a search that found little offline can still do: search OpenStreetMap, paste a location, or choose on the map. */
export function SearchBeyond({ query, noneOffline, link, section, onPaste, onMap }: SearchBeyondProps) {
  const online = useOnline();
  const mapReachable = useMapReachable();
  const [lookOnline, setLookOnline] = useState(false);
  const notes = useRef<HTMLDivElement>(null);
  const canSearch = online && !isShortLink(query);
  const searching = lookOnline && canSearch;
  const { answer, retry } = useOnlineSearch(query, searching);
  const found = Array.isArray(answer)
    ? answer.map((p): Item => ({ kind: 'place', id: spotId(p, p.name), label: p.name, detail: p.detail }))
    : undefined;
  const linkNote = link && (link === 'reading' ? 'search.linkReading' : 'search.linkFailed');
  const onlineNote =
    searching && (!answer ? 'search.searching' : answer === 'failed' ? 'search.osmFailed' : !answer.length && 'search.osmNone');
  const note = linkNote || onlineNote;

  const searchOnline = () => {
    setLookOnline(true);
    retry();
    notes.current?.focus();
  };

  return (
    <>
      {noneOffline && !link && <p class="search-empty">{t('search.none')}</p>}
      <div ref={notes} class="search-notes" tabIndex={-1} aria-live="polite">
        {note && <p class="list-note">{t(note)}</p>}
        {!!found?.length && <p class="visually-hidden">{t('search.count', { n: found.length })}</p>}
      </div>
      {found && section('search.osm', found, LocationOn)}
      <ul class="list search-actions">
        {canSearch && (!lookOnline || answer === 'failed') && (
          <SearchRow icon={Search} label={t('search.online')} note={t('search.onlineNote')} onClick={searchOnline} />
        )}
        <SearchRow icon={ContentPaste} label={t('search.paste')} note={t('search.pasteNote')} onClick={onPaste} />
        {mapReachable && mapSupported() && <SearchRow icon={MapIcon} label={t('search.onMap')} onClick={onMap} />}
      </ul>
    </>
  );
}
