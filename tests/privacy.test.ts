import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ComponentChildren } from 'preact';
import { afterEach, expect, test } from 'vitest';
import appEn from '../src/i18n/en.json';
import fix from '../src/i18n/fix.json';
import appHi from '../src/i18n/hi.json';
import appKn from '../src/i18n/kn.json';
import en from '../src/i18n/legal/en.json';
import hi from '../src/i18n/legal/hi.json';
import kn from '../src/i18n/legal/kn.json';
import { setLang, t, type Lang } from '../src/i18n/t';
import { POLICY_NAMES } from '../src/privacy-hosts';
import { Privacy, PRIVACY, TERMS, updated } from '../src/screens/Privacy';
import { nodes, type Node } from './helpers/vnodes';

const text = (n: ComponentChildren): string =>
  Array.isArray(n) ? n.map(text).join('') : n && typeof n === 'object' ? text((n as Node).props.children) : n == null || typeof n === 'boolean' ? '' : String(n);

/** Attribution, licence and support pages the rider opens from Settings: they get nothing of the rider's. */
const CREDIT_LINKS = ['github.com', 'mangaluru-bus.in', 'mangaloreindia.blogspot.com', 'ksrtc.karnataka.gov.in', 'buymeacoffee.com'];

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

const hostsInCode = new Set(
  sources('src').flatMap((file) => Array.from(readFileSync(file, 'utf8').matchAll(/https?:\/\/([\w.-]+)/g), (m) => m[1])),
);

const policyHosts = new Map(Object.entries(POLICY_NAMES).map(([url, name]) => [new URL(url).host, name]));
const keys = (doc: typeof PRIVACY) => [doc.title, ...doc.sections.flatMap(([heading, paras]) => [heading, ...paras].filter((k): k is string => !!k))];
const privacyEn = keys(PRIVACY).map((k) => (en as Record<string, string>)[k]).join('\n');
const md = (file: string) => readFileSync(file, 'utf8');

afterEach(() => setLang('en'));

test('the policy text has the same keys in every language', () => {
  expect(Object.keys(kn).sort()).toEqual(Object.keys(en).sort());
  expect(Object.keys(hi).sort()).toEqual(Object.keys(en).sort());
});

test('the privacy policy names every outside host the app contacts (#225)', () => {
  const unnamed = [...hostsInCode].filter((h) => !policyHosts.has(h) && !CREDIT_LINKS.includes(h));
  expect(unnamed).toEqual([]);
  for (const name of policyHosts.values()) {
    expect(privacyEn).toContain(name);
    expect(md('PRIVACY.md')).toContain(name);
  }
});

test('the policy and terms name no hosting provider, contact or email address (#225)', () => {
  for (const doc of [privacyEn, keys(TERMS).map((k) => (en as Record<string, string>)[k]).join('\n'), md('PRIVACY.md'), md('TERMS.md')]) {
    expect(doc).not.toMatch(/GitHub|Cloudflare(?! Web Analytics)|contact us|@\w/i);
  }
});

test('PRIVACY.md and TERMS.md say what the in-app screen says (#225)', () => {
  for (const [file, doc] of [
    ['PRIVACY.md', PRIVACY],
    ['TERMS.md', TERMS],
  ] as const) {
    for (const k of keys(doc)) expect(md(file), k).toContain((en as Record<string, string>)[k]);
  }
  expect(md('PRIVACY.md')).toContain(updated('en'));
  expect(md('README.md')).toMatch(/\]\(PRIVACY\.md\)[\s\S]*\]\(TERMS\.md\)/);
});

test('the policy and README name the controls that send reports, not the removed Mark this stop (#262)', () => {
  for (const control of [appEn['fix.button'], appEn['approx.mark'], appEn['report.wrongBus'], appEn['report.problem'], fix.en['fix.other']]) {
    expect(privacyEn).toContain(control);
  }
  expect(md('README.md')).toContain(`**${appEn['fix.button']}**`);
  for (const doc of [privacyEn, md('README.md')]) expect(doc).not.toContain('Mark this stop');
});

test.each([
  ['kn', kn, appKn, 'ಈ ನಿಲ್ದಾಣ ಗುರುತಿಸಿ'],
  ['hi', hi, appHi, 'यह स्टॉप मार्क करें'],
] as const)('the %s policy names the same report controls as the app, not the removed Mark this stop (#262)', (lang, legal, app, removed) => {
  const policy = keys(PRIVACY).map((k) => (legal as Record<string, string>)[k]).join('\n');
  for (const control of [app['fix.button'], app['approx.mark'], app['report.wrongBus'], app['report.problem'], fix[lang]['fix.other']]) {
    expect(policy).toContain(control);
  }
  expect(policy).not.toContain(removed);
});

test.each(['en', 'kn', 'hi'] as Lang[])('the privacy screen shows both documents, every paragraph and the date (%s)', (lang) => {
  setLang(lang);
  const all = nodes(Privacy({ wide: false, lang }));
  const shown = all.map((n) => text(n.props.children));
  expect(all.filter((n) => n.type === 'h2').map((n) => text(n.props.children))).toEqual([t(PRIVACY.title), t(TERMS.title)]);
  for (const k of [...keys(PRIVACY), ...keys(TERMS)]) expect(shown).toContain(t(k));
  expect(shown).toContain(t('privacy.updated', { date: updated(lang) }));
  expect(all.some((n) => n.type === 'h1')).toBe(false);
  expect(nodes(Privacy({ wide: true, lang })).find((n) => n.type === 'h1')?.props.children).toBe(t('legal.title'));
});
