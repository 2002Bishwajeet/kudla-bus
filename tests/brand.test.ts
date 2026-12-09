import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { MAP_CACHE } from '../src/map/offline';
import { BRAND, HOME_TITLE } from '../src/ui/BrandMark';

const read = (path: string) => readFileSync(path, 'utf8');
const RIDER_FACING = ['index.html', 'vite.config.ts', 'src/i18n/en.json', 'src/i18n/kn.json', 'src/i18n/hi.json', 'README.md'];

test('the app is called Mangalore Bus, and the home title carries the search keywords', () => {
  expect(BRAND).toBe('Mangalore Bus');
  expect(HOME_TITLE).toBe('Mangalore Bus: city bus routes, stops & timings');
  expect(read('index.html')).toContain(`<title>${HOME_TITLE.replace('&', '&amp;')}</title>`);
});

test.each(RIDER_FACING)('%s no longer says Kudla Bus', (path) => {
  expect(read(path)).not.toMatch(/Kudla Bus/i);
});

test('the manifest and iOS home-screen names match and fit under an app icon', () => {
  const shortName = /short_name: '([^']+)'/.exec(read('vite.config.ts'))![1];
  const iosName = /name="apple-mobile-web-app-title" content="([^"]+)"/.exec(read('index.html'))![1];
  expect(shortName.length).toBeLessThanOrEqual(12);
  expect(iosName).toBe(shortName);
});

test('saved places, recents and the offline map survive the rename (#187)', () => {
  expect(MAP_CACHE).toBe('kudla-bus-map');
  const keys = execSync(`grep -rhoE "'mb:v1:[A-Za-z]+'" src index.html`, { encoding: 'utf8' }).split('\n').filter(Boolean);
  expect(new Set(keys)).toEqual(
    new Set(
      ['theme', 'lang', 'lastfix', 'locationOk', 'recents', 'pinned', 'operator', 'reports', 'clientId', 'markNoteSeen', 'iosBanner', 'trip', 'offlineMap'].map(
        (k) => `'mb:v1:${k}'`,
      ),
    ),
  );
});
