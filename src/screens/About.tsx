import { version as appVersion } from '../../package.json';
import { useLoad } from '../data';
import { longDate } from '../format';
import { t, type Lang } from '../i18n/t';
import { feedback } from '../report';
import { PRIVACY_HREF } from '../router';
import type { Network } from '../types';
import { BRAND } from '../ui/BrandMark';
import { EmptyState } from '../ui/EmptyState';
import { Report } from '../ui/Report';

export const SOURCE = 'https://github.com/2002Bishwajeet/mangalore-bus';
export const REPO = `${SOURCE}/blob/main/`;
export const SITE: string = import.meta.env.SITE_URL;
const MBUS = 'https://mangaluru-bus.in/';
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
  network: Network | undefined;
  lang: Lang;
  wide: boolean;
  heading: Heading;
}

export function About({ network, lang, wide, heading: H }: AboutProps) {
  return (
    <>
      <section>
        <H class="list-header">{BRAND}</H>
        <VersionNote version={network?.version} lang={lang} />
      </section>
      <div class="list">
        <a class="list-item" href={SITE} target="_blank" rel="noopener">
          {SITE.split('/')[2]}
        </a>
        <a class="list-item" href={PRIVACY_HREF}>
          {t('legal.title')}
        </a>
      </div>
      <Report label="report.problem" toReport={feedback} />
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
