import { existsSync } from 'node:fs';
import type { ComponentChildren, VNode } from 'preact';
import { afterEach, expect, test } from 'vitest';
import en from '../src/i18n/en.json';
import { setLang, type Lang } from '../src/i18n/t';
import { version } from '../package.json';
import { APP_VERSION } from '../src/version';
import { About, Credits, LazySupport, REPO, SITE, SOURCE, VersionNote, dataVersion } from '../src/screens/About';
import { OfflineMapCard } from '../src/screens/Settings';
import { ProblemReport } from '../src/screens/ProblemReport';
import { nodes, type Node } from './helpers/vnodes';

const text = (n: ComponentChildren): string =>
  Array.isArray(n) ? n.map(text).join('') : n && typeof n === 'object' ? text((n as Node).props.children) : n == null || typeof n === 'boolean' ? '' : String(n);

afterEach(() => setLang('en'));

test.each(['en', 'kn', 'hi'] as Lang[])('Settings credits MangaluruBus, Wikipedia, Mangalore-Bus-Routes and the Mangalore India blog, and links to mangaluru-bus.in and the blog (%s)', (lang) => {
  setLang(lang);
  const all = nodes(Credits({ sources: [] }));
  const routes = all.filter((n) => n.type === 'p').map((n) => text(n.props.children)).find((s) => s.includes('MangaluruBus (mangaluru-bus.in)'));
  expect(routes).toMatch(/Wikipedia .*\(CC BY-SA 4\.0\), Mangalore-Bus-Routes \(MIT\), Mangalore India .* \(mangaloreindia\.blogspot\.com\)$/);
  const link = all.find((n) => n.type === 'a' && n.props.href === 'https://mangaluru-bus.in/');
  expect(text(link?.props.children)).toContain('MangaluruBus');
  const blog = all.find((n) => n.type === 'a' && n.props.href === 'https://mangaloreindia.blogspot.com/p/local-bus-transport.html');
  expect(text(blog?.props.children)).toContain('Mangalore India');
});

test('Settings credits KSRTC for timings only once network.json lists its timetable (#142)', () => {
  const notes = (sources: Parameters<typeof Credits>[0]['sources']) =>
    nodes(Credits({ sources }))
      .filter((n) => n.type === 'p')
      .map((n) => text(n.props.children));
  const timetable = { name: 'KSRTC', url: 'https://ksrtc.karnataka.gov.in/storage/pdf-files/Time%20Table/Mangaluru.pdf', licence: 'Timings: KSRTC (ksrtc.karnataka.gov.in)', fetched: '2026-12-08' };
  expect(notes([]).join(' ')).not.toContain('KSRTC');
  expect(notes([timetable])).toContain('Timings: KSRTC (ksrtc.karnataka.gov.in)');
});

test('credits sit one heading level down inside the desktop About group (#213)', () => {
  const level = (heading?: 'h2' | 'h3') => nodes(Credits({ sources: [], heading })).find((n) => n.props.class === 'list-header')?.type;
  expect(level()).toBe('h2');
  expect(level('h3')).toBe('h3');
});

test('About lists the app and its version, the website, privacy and terms, Report a problem, credits, the source code, then Support (#234, #239)', () => {
  const tree = About({ data: undefined, lang: 'en', wide: false, heading: 'h3' });
  const items = nodes(tree).flatMap((n): string[] => {
    const type: unknown = n.type;
    if (type === 'h3') return [`heading ${text(n.props.children)}`];
    if (type === 'a') return [String(n.props.href)];
    if (type === ProblemReport) return ['report'];
    if (type === VersionNote) return ['version'];
    if (type === Credits) return ['credits'];
    if (type === LazySupport) return ['support'];
    return [];
  });
  expect(items).toEqual(['heading Mangalore Bus', 'version', 'https://mangalorebus.in/', '#/privacy', 'report', 'credits', SOURCE, 'support']);
  expect(SITE).toBe('https://mangalorebus.in/');
  expect(text(nodes(tree).find((n) => n.props.href === SITE)?.props.children)).toBe('mangalorebus.in');
  expect(en['report.problem']).toBe('Report a problem');
});

test('the credits name MangaluruBus, OpenStreetMap, KSRTC and Protomaps, and every licence link is a file in the repo (#234)', () => {
  const ksrtc = { name: 'KSRTC', url: 'https://ksrtc.karnataka.gov.in/x.pdf', licence: '', fetched: '' };
  const all = nodes(Credits({ sources: [ksrtc] }));
  const notes = all.filter((n) => n.type === 'p').map((n) => text(n.props.children)).join(' ');
  for (const name of ['MangaluruBus', 'OpenStreetMap contributors', 'KSRTC', 'Protomaps']) expect(notes).toContain(name);
  const files = all.map((n) => String(n.props.href ?? '')).filter((h) => h.startsWith(REPO)).map((h) => h.slice(REPO.length));
  expect(files).toEqual(['LICENSE', 'DATA_LICENSE.md', 'NOTICE.md']);
  for (const file of files) expect(existsSync(file), file).toBe(true);
});

const find = (n: ComponentChildren, type: string) => nodes(n).find((v) => v.type === type);
const card = (status: Parameters<typeof OfflineMapCard>[0]['status']) => OfflineMapCard({ status, lang: 'en', onDownload() {} });

test('data version shows only the long date', () => {
  expect(dataVersion('2026-03-05T10:20:30Z', 'en')).toBe('Updated March 5, 2026');
  expect(dataVersion(undefined, 'en')).toBe('—');
  expect(dataVersion('v7', 'en')).toBe('v7');
});

test('the data date is followed by the app version from package.json (#170)', () => {
  expect(text(VersionNote({ version: '2026-03-05T10:20:30Z', lang: 'en' }))).toBe(`Updated March 5, 2026 · App ${APP_VERSION}`);
});

test('the app version carries the build commit, so each deploy shows a new version', () => {
  expect(APP_VERSION).toMatch(new RegExp(`^${version.replace(/\./g, '\\.')}\\+[0-9a-f]{7}$`));
});

test('offline map card: not downloaded offers Download with size and no progress bar', () => {
  const c = card({ state: 'none', bytes: 12_300_000 });
  expect(text(find(c, 'p')?.props.children)).toBe('Not downloaded');
  expect(text(find(c, 'button')?.props.children)).toBe('Download · 12.3 MB');
  expect(text(find(c, 'h2')?.props.children)).toBe('Offline map');
  expect(find(c, 'progress')).toBeUndefined();
});

test('offline map card: downloading shows progress and a disabled button', () => {
  const c = card({ state: 'downloading', done: 5, total: 10 });
  const bar = find(c, 'progress') as VNode<{ max: number; value: number }>;
  expect([bar.props.max, bar.props.value]).toEqual([10, 5]);
  expect(text(find(c, 'p')?.props.children)).toContain('50%');
  const btn = find(c, 'button') as VNode<{ 'aria-disabled': boolean; onClick?: unknown }>;
  expect(btn.props['aria-disabled']).toBe(true);
  expect(btn.props.onClick).toBeUndefined();
});

test('offline map card: ready offers Remove and no progress bar', () => {
  const c = card({ state: 'ready', bytes: 12_300_000, date: Date.UTC(2026, 2, 5) });
  expect(text(find(c, 'button')?.props.children)).toBe('Remove offline map');
  expect(find(c, 'progress')).toBeUndefined();
});
