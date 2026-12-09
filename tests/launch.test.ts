import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import config from '../vite.config';
import { buildPages } from '../scripts/pages/pages';
import type { Network } from '../src/types';
import pkg from '../package.json';

const read = (path: string) => readFileSync(path, 'utf8');
const TEXT = /\.(md|ts|tsx|json|html|css|txt|xml)$/;
const files = (path: string): string[] =>
  statSync(path).isDirectory() ? readdirSync(path).flatMap((f) => files(join(path, f))) : TEXT.test(path) ? [path] : [];
const SCANNED = ['src', 'docs', 'index.html', 'README.md', 'PRIVACY.md', 'TERMS.md', 'NOTICE.md', 'DATA_LICENSE.md'].flatMap(files);
const SITE = 'https://mangalorebus.in/';

test('no https:// URL in the app or its docs points at an old host, the old path or localhost (#234)', () => {
  const urls = SCANNED.flatMap((file) => [...read(file).matchAll(/https:\/\/[^\s"'`)<>\]]+/g)].map(([url]) => `${file}: ${url}`));
  expect(urls.length).toBeGreaterThan(20);
  expect(urls.filter((u) => /github\.io|workers\.dev|\/kudla-bus|localhost/.test(u))).toEqual([]);
});

test('the README and package description carry no stale claims (#234)', () => {
  const readme = read('README.md');
  expect(readme).not.toMatch(/no server/i);
  expect(readme).not.toMatch(/I'm here/);
  expect(pkg.description).not.toMatch(/no server/i);
  expect(readme).toContain('docs/screenshots/desktop.png');
  expect(read('CHANGELOG.md').split('\n## ')[1]).toMatch(/^Unreleased/);
});

test('the page names its canonical URL, and robots.txt points at the generated sitemap (#234, #241)', () => {
  expect(config.define?.['import.meta.env.SITE_URL']).toBe(JSON.stringify(SITE));
  const html = read('index.html');
  expect(html).toContain('<link rel="canonical" href="%SITE_URL%" />');
  expect(html).toContain('<meta property="og:url" content="%SITE_URL%" />');
  expect(read('public/robots.txt')).toMatch(/^User-agent: \*\nAllow: \/\n/);
  expect(read('public/robots.txt')).toContain(`Sitemap: ${SITE}sitemap.xml`);
  expect(existsSync('public/sitemap.xml')).toBe(false);
  const network: Network = JSON.parse(read('public/data/network.json'));
  expect(buildPages(network, SITE).get('sitemap.xml')).toContain(`<loc>${SITE}</loc>`);
});
