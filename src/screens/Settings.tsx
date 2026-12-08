import { useEffect, useState } from 'preact/hooks';
import type { NetworkState } from '../data';
import { t, type Lang } from '../i18n/t';
import { downloadOfflineMap, offlineMapStatus, removeOfflineMap, type OfflineMap } from '../map/offline';
import { mapSupported } from '../map/support';
import { pinned, read, recents, write, type Pinned } from '../storage';
import { Close, History, PushPin } from '../ui/icons';
import { showSnackbar } from '../ui/Snackbar';
import { OperatorFilter, useBusFilter } from '../ui/OperatorFilter';

type Theme = 'system' | 'light' | 'dark';
// index.html reads the same key before first paint, so a saved theme never flashes.
const THEME_KEY = 'mb:v1:theme';
const REPO = 'https://github.com/2002Bishwajeet/kudla-bus/blob/main/';
const MBUS = 'https://mangaluru-bus.in/';

// Endonyms: each language is always shown in its own script.
const LANGS: [Lang, string][] = [
  ['en', 'English'],
  ['kn', 'ಕನ್ನಡ'],
  ['hi', 'हिन्दी'],
];
const THEMES: [Theme, string][] = [
  ['system', 'settings.themeSystem'],
  ['light', 'settings.themeLight'],
  ['dark', 'settings.themeDark'],
];

function readTheme(): Theme {
  const v = read<unknown>(THEME_KEY, 'system');
  return v === 'light' || v === 'dark' ? v : 'system';
}

/** "2026-12-08" (optionally with a suffix) plus the date in the reader's language. */
function dataVersion(version: string | undefined, lang: Lang): string {
  if (!version) return '—';
  const d = /^\d{4}-\d{2}-\d{2}/.test(version) ? new Date(version.slice(0, 10)) : null;
  if (!d || isNaN(+d)) return version;
  const date = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  return `${version} · ${date.format(d)}`;
}

function offlineMapNote(status: OfflineMap, lang: Lang): string {
  const size = (bytes: number) =>
    new Intl.NumberFormat(lang, { style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: 1 }).format(bytes / 1e6);
  if (status.state === 'none') return t('offlineMap.none', { size: size(status.bytes) });
  if (status.state === 'ready') {
    const date = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', day: 'numeric' }).format(status.date);
    return t('offlineMap.ready', { size: size(status.bytes), date });
  }
  const percent = new Intl.NumberFormat(lang, { style: 'percent' }).format(status.total ? status.done / status.total : 0);
  return t('offlineMap.downloading', { percent });
}

export function Credits() {
  return (
    <section>
      <h2 class="list-header">{t('settings.attribution')}</h2>
      <p class="list-note">{t('attr.osm')}</p>
      <p class="list-note">{t('attr.routes')}</p>
      <p class="list-note">{t('attr.map')}</p>
      <p class="list-note">{t('attr.icons')}</p>
      <div class="list">
        <a class="list-item" href={MBUS} target="_blank" rel="noopener">
          {t('attr.mbusSite')}
        </a>
        <a class="list-item" href={REPO + 'LICENSE'} target="_blank" rel="noopener">
          {t('settings.codeLicence')}
        </a>
        <a class="list-item" href={REPO + 'DATA_LICENSE.md'} target="_blank" rel="noopener">
          {t('settings.dataLicence')}
        </a>
      </div>
    </section>
  );
}

function OfflineMapSection({ lang }: { lang: Lang }) {
  const [status, setStatus] = useState<OfflineMap>();
  const refresh = () => offlineMapStatus().then(setStatus, () => setStatus(undefined));
  const download = () =>
    downloadOfflineMap((done, total) => setStatus({ state: 'downloading', done, total })).then(refresh, () => {
      void refresh();
      showSnackbar({ message: 'offlineMap.failed', actionLabel: 'action.retry', onAction: download });
    });

  useEffect(() => {
    offlineMapStatus().then((s) => {
      setStatus(s);
      if (s.state === 'downloading') void download();
    }, () => {});
  }, []);

  if (!status) return null;
  const busy = status.state === 'downloading';
  return (
    <section>
      <h2 class="list-header">{t('offlineMap.title')}</h2>
      <p class="list-note" aria-live="polite">
        {offlineMapNote(status, lang)}
      </p>
      <div class="list">
        <button
          class="list-item"
          type="button"
          aria-disabled={busy}
          onClick={busy ? undefined : status.state === 'ready' ? () => removeOfflineMap().then(refresh) : download}
        >
          <span class="list-item-text">{t(status.state === 'ready' ? 'offlineMap.remove' : 'offlineMap.download')}</span>
        </button>
      </div>
    </section>
  );
}

interface SettingsProps {
  lang: Lang;
  onLang: (l: Lang) => void;
  net: NetworkState;
  pins: Pinned[];
  onPins: (pins: Pinned[]) => void;
}

export function Settings({ lang, onLang, net, pins, onPins }: SettingsProps) {
  const [theme, setTheme] = useState(readTheme);
  const [filter, setFilter] = useBusFilter();
  const [canMap] = useState(mapSupported);

  const pickTheme = (v: Theme) => {
    setTheme(v);
    write(THEME_KEY, v);
    if (v === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', v);
  };

  const clearRecents = () => {
    const cleared = recents.get();
    recents.clear();
    showSnackbar({
      message: 'settings.recentsCleared',
      actionLabel: 'action.undo',
      onAction: () => [...cleared].reverse().forEach(recents.add),
    });
  };

  return (
    <div class="settings">
      <fieldset>
        <legend class="list-header">{t('settings.language')}</legend>
        <div class="list">
          {LANGS.map(([v, name]) => (
            <label class="list-item" key={v}>
              <input class="radio" type="radio" name="lang" checked={lang === v} onChange={() => onLang(v)} />
              <span class="list-item-text" lang={v}>
                {name}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend class="list-header">{t('settings.theme')}</legend>
        <div class="list">
          {THEMES.map(([v, key]) => (
            <label class="list-item" key={v}>
              <input class="radio" type="radio" name="theme" checked={theme === v} onChange={() => pickTheme(v)} />
              <span class="list-item-text">{t(key)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <OperatorFilter value={filter} onChange={setFilter} showLabel />

      <section>
        <h2 class="list-header">{t('settings.pinned')}</h2>
        {pins.length ? (
          <ul class="list">
            {pins.map((p) => (
              <li class="list-item list-item-trailing" key={p.name}>
                <PushPin />
                <span class="list-item-text">{p.name}</span>
                <button
                  class="icon-btn"
                  type="button"
                  aria-label={t('settings.unpin', { name: p.name })}
                  onClick={() => {
                    pinned.remove(p.name);
                    onPins(pinned.get());
                  }}
                >
                  <Close />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p class="list-note">{t('settings.pinnedEmpty')}</p>
        )}
        <div class="list">
          <button class="list-item" type="button" onClick={clearRecents}>
            <History />
            <span class="list-item-text">{t('settings.clearRecents')}</span>
          </button>
        </div>
      </section>

      <section>
        <h2 class="list-header">{t('settings.dataVersion')}</h2>
        <p class="list-note">{dataVersion(net.status === 'ready' ? net.data.network.version : undefined, lang)}</p>
      </section>

      {canMap && <OfflineMapSection lang={lang} />}

      <Credits />
    </div>
  );
}
