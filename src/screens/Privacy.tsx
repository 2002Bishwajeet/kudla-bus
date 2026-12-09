import { longDate } from '../format';
import en from '../i18n/legal/en.json';
import hi from '../i18n/legal/hi.json';
import kn from '../i18n/legal/kn.json';
import { addStrings, t, type Lang } from '../i18n/t';

addStrings({ en, kn, hi });

/** Each section: an optional subheading key and its paragraph keys. PRIVACY.md and TERMS.md carry the same English text. */
interface Doc {
  id: string;
  title: string;
  sections: [heading: string | null, paragraphs: string[]][];
}

const UPDATED = new Date('2026-12-09');

export const updated = (lang: Lang): string => longDate(UPDATED, lang, 'UTC');

export const PRIVACY: Doc = {
  id: 'privacy',
  title: 'privacy.title',
  sections: [
    [null, ['privacy.none', 'privacy.location']],
    ['privacy.reports', ['privacy.reportsWhen', 'privacy.reportsWhat', 'privacy.reportsKept', 'privacy.reportsUse']],
    ['privacy.others', ['privacy.photon', 'privacy.google']],
    [null, ['privacy.children', 'privacy.changes']],
  ],
};

export const TERMS: Doc = {
  id: 'terms',
  title: 'terms.title',
  sections: [[null, ['terms.free', 'terms.data', 'terms.alert', 'terms.reports', 'terms.licences', 'terms.changes']]],
};

export function Privacy({ wide, lang }: { wide: boolean; lang: Lang }) {
  return (
    <div class="page legal">
      {wide && <h1 class="title">{t('legal.title')}</h1>}
      {[PRIVACY, TERMS].map(({ id, title, sections }) => (
        <section key={id} aria-labelledby={id}>
          <h2 id={id}>{t(title)}</h2>
          {id === PRIVACY.id && <p class="legal-date">{t('privacy.updated', { date: updated(lang) })}</p>}
          {sections.flatMap(([heading, paragraphs]) => [
            heading && <h3 key={heading}>{t(heading)}</h3>,
            ...paragraphs.map((k) => <p key={k}>{t(k)}</p>),
          ])}
        </section>
      ))}
    </div>
  );
}
