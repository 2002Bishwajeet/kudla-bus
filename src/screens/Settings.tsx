import { useEffect, useState } from 'preact/hooks';
import type { NetworkState } from '../data';
import { t, type Lang } from '../i18n/t';
import { pinned, read, recents, write, type Recent } from '../storage';
import { Close, History, PushPin } from '../ui/icons';
import { OperatorFilter, useBusFilter } from '../ui/OperatorFilter';

type Theme = 'system' | 'light' | 'dark';
// index.html reads the same key before first paint, so a saved theme never flashes.
const THEME_KEY = 'mb:v1:theme';
const REPO = 'https://github.com/2002Bishwajeet/kudla-bus/blob/main/';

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

export function Settings({ lang, onLang, net }: { lang: Lang; onLang: (l: Lang) => void; net: NetworkState }) {
  const [theme, setTheme] = useState(readTheme);
  const [filter, setFilter] = useBusFilter();
  const [pins, setPins] = useState(pinned.get);
  const [cleared, setCleared] = useState<Recent[] | null>(null);

  useEffect(() => {
    if (!cleared) return;
    const id = setTimeout(() => setCleared(null), 8000);
    return () => clearTimeout(id);
  }, [cleared]);

  const pickTheme = (v: Theme) => {
    setTheme(v);
    write(THEME_KEY, v);
    if (v === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', v);
  };

  const clearRecents = () => {
    setCleared(recents.get());
    recents.clear();
  };

  const undo = () => {
    // add() puts each item first, so replay oldest to newest to keep the order.
    cleared?.slice().reverse().forEach(recents.add);
    setCleared(null);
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
                    setPins(pinned.get());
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

      <section>
        <h2 class="list-header">{t('settings.attribution')}</h2>
        <p class="list-note">{t('attr.osm')}</p>
        <p class="list-note">{t('attr.routes')}</p>
        <p class="list-note">{t('attr.map')}</p>
        <p class="list-note">{t('attr.icons')}</p>
        <div class="list">
          <a class="list-item" href={REPO + 'LICENSE'} target="_blank" rel="noopener">
            {t('settings.codeLicence')}
          </a>
          <a class="list-item" href={REPO + 'DATA_LICENSE.md'} target="_blank" rel="noopener">
            {t('settings.dataLicence')}
          </a>
        </div>
      </section>

      <div class="visually-hidden" role="status">
        {cleared ? t('settings.recentsCleared') : ''}
      </div>
      <div class="snackbar" hidden={!cleared}>
        <span aria-hidden="true">{cleared ? t('settings.recentsCleared') : ''}</span>
        {cleared && (
          <button class="btn-text" type="button" onClick={undo}>
            {t('action.undo')}
          </button>
        )}
      </div>
    </div>
  );
}
