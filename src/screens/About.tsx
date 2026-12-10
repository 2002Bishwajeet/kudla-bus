import { APP_VERSION as appVersion } from '../version';
import { BRAND } from '../brand';
import { useLoad } from '../data';
import { longDate } from '../format';
import { useState } from 'preact/hooks';
import { addStrings, t, type Lang } from '../i18n/t';
import { checkNow, tripActive } from '../pwa';
import { PRIVACY_HREF } from '../router';
import type { NetworkData } from '../data';
import type { Network } from '../types';
import { EmptyState } from '../ui/EmptyState';
import { ProblemReport } from './ProblemReport';

export const SOURCE = 'https://github.com/2002Bishwajeet/mangalore-bus';
export const REPO = `${SOURCE}/blob/main/`;
export const SITE: string = import.meta.env.SITE_URL;
const MBUS = 'https://mangaluru-bus.in/';
const BLOG = 'https://mangaloreindia.blogspot.com/p/local-bus-transport.html';
const KSRTC = 'https://ksrtc.karnataka.gov.in/';

export type Heading = 'h2' | 'h3';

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
        <a class="list-item" href={BLOG} target="_blank" rel="noopener">
          {t('attr.blogSite')}
        </a>
        <a class="list-item" href={REPO + 'LICENSE'} target="_blank" rel="noopener">
          {t('settings.codeLicence')}
        </a>
        <a class="list-item" href={REPO + 'DATA_LICENSE.md'} target="_blank" rel="noopener">
          {t('settings.dataLicence')}
        </a>
        <a class="list-item" href={REPO + 'NOTICE.md'} target="_blank" rel="noopener">
          {t('settings.notices')}
        </a>
      </div>
    </section>
  );
}

const loadSupport = () => import('./Support');

export function LazySupport(props: { wide: boolean; heading: Heading }) {
  const chunk = useLoad(loadSupport);
  if (chunk.status === 'ready') return <chunk.data.Support {...props} />;
  if (chunk.status === 'error')
    return <EmptyState message={t('state.offlineFirst')} action={t('action.retry')} onAction={chunk.retry} />;
  return null;
}

interface AboutProps {
  data: NetworkData | undefined;
  lang: Lang;
  wide: boolean;
  heading: Heading;
}

export function About({ data, lang, wide, heading: H }: AboutProps) {
  const network = data?.network;
  return (
    <>
      <section>
        <H class="list-header">{BRAND}</H>
        <VersionNote version={network?.version} lang={lang} />
        <UpdateCheck />
      </section>
      <div class="list">
        <a class="list-item" href={SITE} target="_blank" rel="noopener">
          {SITE.split('/')[2]}
        </a>
        <a class="list-item" href={PRIVACY_HREF}>
          {t('legal.title')}
        </a>
      </div>
      <ProblemReport data={data} />
      <Credits sources={network?.sources ?? []} heading={H} />
      <div class="list">
        <a class="list-item" href={SOURCE} target="_blank" rel="noopener">
          {t('settings.source')}
        </a>
      </div>
      <LazySupport wide={wide} heading={H} />
    </>
  );
}
