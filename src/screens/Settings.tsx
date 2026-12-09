import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { version as appVersion } from '../../package.json';
import type { NetworkState } from '../data';
import type { Network } from '../types';
import { longDate, number, unit } from '../format';
import { addStrings, t, type Lang } from '../i18n/t';
import { downloadOfflineMap, removeOfflineMap, watchOfflineMap, type OfflineMap } from '../map/offline';
import { mapSupported } from '../map/support';
import { PRIVACY_HREF } from '../router';
import { checkNow, tripActive } from '../pwa';
import { pinned, read, recents, write, type Pinned } from '../storage';
import { Close, History, PushPin } from '../ui/icons';
import { showSnackbar } from '../ui/Snackbar';
import { OperatorFilter, useBusFilter } from '../ui/OperatorFilter';

type Theme = 'system' | 'light' | 'dark';
// index.html reads the same key before first paint, so a saved theme never flashes.
const THEME_KEY = 'mb:v1:theme';
const REPO = 'https://github.com/2002Bishwajeet/mangalore-bus/blob/main/';
const MBUS = 'https://mangaluru-bus.in/';
const KSRTC = 'https://ksrtc.karnataka.gov.in/';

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

export function dataVersion(version: string | undefined, lang: Lang): string {
  if (!version) return '—';
  const d = /^\d{4}-\d{2}-\d{2}/.test(version) ? new Date(version.slice(0, 10)) : null;
  if (!d || isNaN(+d)) return version;
  return t('settings.dataUpdated', { date: longDate(d, lang, 'UTC') });
}

export function VersionNote({ version, lang }: { version: string | undefined; lang: Lang }) {
  return (
    <p class="list-note">
      {dataVersion(version, lang)}
      <span aria-hidden="true"> · </span>
      {t('settings.appVersion', { version: appVersion })}
    </p>
  );
}

/** The status key to show after the rider's check; a strings chunk that fails to load asks them to try again. */
export async function checkStatus(checking: () => void): Promise<string> {
  try {
    addStrings((await import('../i18n/update.json')).default);
    checking();
    const result = await checkNow();
    return 'update.' + (result === 'updating' && tripActive() ? 'trip' : result);
  } catch {
    return 'action.retry';
  }
}

function UpdateCheck() {
  const [status, setStatus] = useState('');
  const check = async () => setStatus(await checkStatus(() => setStatus('update.checking')));
  return (
    <>
      <div class="list">
        <button class="list-item" type="button" onClick={check}>
          {t('update.check')}
        </button>
      </div>
      <p class="list-note" aria-live="polite">
        {status && t(status)}
      </p>
    </>
  );
}

const megabytes = (bytes: number, lang: Lang) => unit(bytes / 1e6, 'megabyte', lang, 1, 0);

function offlineMapNote(status: OfflineMap, lang: Lang): string {
  if (status.state === 'none') return t('offlineMap.none');
  if (status.state === 'ready') {
    if (status.date === undefined) return t('offlineMap.readyUndated', { size: megabytes(status.bytes, lang) });
    return t('offlineMap.ready', { size: megabytes(status.bytes, lang), date: longDate(status.date, lang) });
  }
  const percent = number(status.total ? status.done / status.total : 0, lang, { style: 'percent' });
  return t('offlineMap.downloading', { percent });
}

type Heading = 'h2' | 'h3';

export function Credits({ sources, heading: H = 'h2' }: { sources: Network['sources']; heading?: Heading }) {
  return (
    <section>
      <H class="list-header">{t('settings.attribution')}</H>
      <p class="list-note">{t('attr.osm')}</p>
      <p class="list-note">{t('attr.routes')}</p>
      {sources.some((s) => s.url.startsWith(KSRTC)) && <p class="list-note">{t('attr.ksrtcTimings')}</p>}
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

export function OfflineMapCard({ status, lang, onDownload }: { status: OfflineMap; lang: Lang; onDownload: () => void }) {
  const busy = status.state === 'downloading';
  const ready = status.state === 'ready';
  return (
    <div class="card offline-map">
      <h2 class="offline-map-title">{t('offlineMap.title')}</h2>
      <p class="offline-map-status" aria-live="polite">
        {offlineMapNote(status, lang)}
      </p>
      {busy && <progress max={status.total || 1} value={status.done} aria-label={t('offlineMap.title')} />}
      <button
        class={ready ? 'btn-secondary' : 'btn'}
        type="button"
        aria-disabled={busy}
        onClick={busy ? undefined : ready ? removeOfflineMap : onDownload}
      >
        {ready ? t('offlineMap.remove') : t('offlineMap.download', { size: megabytes(busy ? status.total : status.bytes, lang) })}
      </button>
    </div>
  );
}

function OfflineMapSection({ lang }: { lang: Lang }) {
  const [status, setStatus] = useState<OfflineMap>();
  useEffect(() => watchOfflineMap(setStatus), []);
  const download = () =>
    downloadOfflineMap().catch(() =>
      showSnackbar({ message: 'offlineMap.failed', actionLabel: 'action.retry', onAction: download }),
    );

  if (!status) return null;
  return (
    <section>
      <OfflineMapCard status={status} lang={lang} onDownload={download} />
    </section>
  );
}

interface GroupProps {
  title: string | false;
  children: ComponentChildren;
}

function Group({ title, children }: GroupProps) {
  return (
    <section class="settings-group">
      {title && <h2 class="settings-group-title">{title}</h2>}
      {children}
    </section>
  );
}

interface SettingsProps {
  wide: boolean;
  lang: Lang;
  onLang: (l: Lang) => void;
  net: NetworkState;
  pins: Pinned[];
  onPins: (pins: Pinned[]) => void;
}

export function Settings({ wide, lang, onLang, net, pins, onPins }: SettingsProps) {
  const [theme, setTheme] = useState(readTheme);
  const [filter, setFilter] = useBusFilter();
  const title = (key: string) => wide && t(key);
  const Sub: Heading = wide ? 'h3' : 'h2';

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
      {wide && <h1 class="title page-title">{t('nav.settings')}</h1>}
      <div>
        <Group title={title('settings.display')}>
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
        </Group>

        <Group title={title('settings.buses')}>
          <OperatorFilter value={filter} onChange={setFilter} showLabel />
          <p class="list-note">{t('settings.busesNote')}</p>
        </Group>

        {mapSupported() && <OfflineMapSection lang={lang} />}
      </div>

      <div>
        <Group title={title('settings.yourData')}>
          <section>
            <Sub class="list-header">{t('settings.pinned')}</Sub>
            {pins.length ? (
              <ul class="list">
                {pins.map((p) => (
                  <li class="list-item list-item-trailing" key={`${p.kind}:${p.id}`}>
                    <PushPin />
                    <span class="list-item-text">{p.name}</span>
                    <button
                      class="icon-btn"
                      type="button"
                      aria-label={t('settings.unpin', { name: p.name })}
                      onClick={() => {
                        pinned.remove(p);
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
          </section>
          <div class="list">
            <button class="list-item" type="button" onClick={clearRecents}>
              <History />
              <span class="list-item-text">{t('settings.clearRecents')}</span>
            </button>
          </div>
        </Group>

        <Group title={title('settings.about')}>
          <section>
            <Sub class="list-header">{t('settings.dataVersion')}</Sub>
            <VersionNote version={net.status === 'ready' ? net.data.network.version : undefined} lang={lang} />
            <UpdateCheck />
          </section>

          <div class="list">
            <a class="list-item" href={PRIVACY_HREF}>
              {t('legal.title')}
            </a>
          </div>

          <Credits sources={net.status === 'ready' ? net.data.network.sources : []} heading={Sub} />
        </Group>
      </div>
    </div>
  );
}
