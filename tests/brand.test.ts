import { readFileSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { expect, test, vi } from 'vitest';
import config from '../vite.config';
import { MAP_CACHE } from '../src/map/offline';
import { BRAND, HOME_TITLE } from '../src/ui/BrandMark';
import { addSplashLinks } from '../src/splash';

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

test('saved places and recents survive the renames, and the map cache carries the new name (#187, #207)', () => {
  expect(MAP_CACHE).toBe('mangalore-bus-map');
  const keys = execSync(`grep -rhoE "'mb:v1:[A-Za-z]+'" src index.html`, { encoding: 'utf8' }).split('\n').filter(Boolean);
  expect(new Set(keys)).toEqual(
    new Set(
      ['theme', 'lang', 'lastfix', 'locationOk', 'recents', 'pinned', 'operator', 'reports', 'clientId', 'markNoteSeen', 'iosBanner', 'trip', 'offlineMap', 'appVersion'].map(
        (k) => `'mb:v1:${k}'`,
      ),
    ),
  );
});

const pngSize = (path: string) => {
  const png = readFileSync(path);
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

test.each([
  ['public/icons/icon-192.png', 192, 192],
  ['public/icons/icon-512.png', 512, 512],
  ['public/icons/icon-maskable-512.png', 512, 512],
  ['public/icons/apple-touch-icon.png', 180, 180],
  ['public/og.png', 1200, 630],
  ['docs/brand/banner.png', 1280, 320],
])('%s is %i×%i (#195)', (path, width, height) => {
  expect(pngSize(path)).toEqual([width, height]);
});

test('the README opens with the banner, which stays under 120 KB (#195)', () => {
  expect(read('README.md').split('\n')[0]).toMatch(/^!\[[^\]]+\]\(docs\/brand\/banner\.png\)$/);
  expect(statSync('docs/brand/banner.png').size).toBeLessThanOrEqual(120 * 1024);
});

test('the favicon is drawn, with no letters (#195)', () => {
  expect(read('public/favicon.svg')).not.toMatch(/<text/);
});

test('the link preview is a large image at an absolute URL under the deploy base (#195)', () => {
  const html = read('index.html');
  const meta = (attr: string, name: string) => new RegExp(`<meta ${attr}="${name}" content="([^"]+)"`).exec(html)?.[1];
  expect(meta('property', 'og:image')).toBe('%SITE_URL%og.png');
  expect(meta('name', 'twitter:image')).toBe('%SITE_URL%og.png');
  expect(meta('name', 'twitter:card')).toBe('summary_large_image');
  expect(config.define?.['import.meta.env.SITE_URL']).toBe(JSON.stringify(`https://mangalorebus.in${config.base}`));
});

test('the deploy build serves the app, its manifest and service worker from the root of mangalorebus.in (#230)', async () => {
  const deploy = read('.github/workflows/deploy.yml');
  const env = (name: string) => new RegExp(`${name}: (\\S+)`).exec(deploy)?.[1];
  vi.stubEnv('BASE', env('BASE'));
  vi.stubEnv('ORIGIN', env('ORIGIN'));
  vi.resetModules();
  const { default: built } = await import('../vite.config');
  vi.unstubAllEnvs();
  expect(built.base).toBe('/');
  expect(built.define?.['import.meta.env.SITE_URL']).toBe(JSON.stringify('https://mangalorebus.in/'));
  expect(read('vite.config.ts')).toMatch(/start_url: base,\s+scope: base,/);
  expect(read('public/CNAME').trim()).toBe('mangalorebus.in');
});

test('the link preview is not precached for every rider (#195)', () => {
  expect(read('vite.config.ts')).toMatch(/globIgnores: \[[^\]]*'og\.png'/);
});

type Link = { rel: string; media: string; href: string };

const startupImages = () => {
  const head: Link[] = [];
  vi.stubGlobal('document', { createElement: () => ({}), head: { append: (link: Link) => head.push(link) } });
  addSplashLinks();
  vi.unstubAllGlobals();
  return head.map(({ rel, media, href }) => {
    expect(rel).toBe('apple-touch-startup-image');
    const px = (feature: string) => Number(new RegExp(`\\(${feature}: (\\d+)(?:px)?\\)`).exec(media)![1]);
    const ratio = px('-webkit-device-pixel-ratio');
    return {
      media,
      file: `public/splash/${href.split('splash/')[1]}`,
      size: [px('device-width') * ratio, px('device-height') * ratio],
      scheme: /\(prefers-color-scheme: (light|dark)\)/.exec(media)![1],
    };
  });
};

test('every iPhone and iPad startup image exists at the size its link states (#235)', () => {
  const links = startupImages();
  expect(links.length).toBeGreaterThanOrEqual(30);
  for (const { media, file, size } of links) {
    expect(media).toContain('(orientation: portrait)');
    expect(pngSize(file), file).toEqual(size);
    expect(statSync(file).size, file).toBeLessThanOrEqual(40 * 1024);
  }
});

test('each startup size has a light and a dark image (#235)', () => {
  const links = startupImages();
  const sizes = (scheme: string) => links.filter((l) => l.scheme === scheme).map((l) => l.size.join('x'));
  expect(sizes('dark')).toEqual(sizes('light'));
  expect(new Set(sizes('light')).size).toBe(sizes('light').length);
  for (const size of ['1290x2796', '1179x2556', '1284x2778', '1170x2532', '1125x2436', '1242x2688', '828x1792', '1242x2208', '750x1334', '640x1136', '2048x2732', '1668x2388', '1640x2360', '1620x2160', '1536x2048']) {
    expect(sizes('light')).toContain(size);
  }
});

test('the Android splash is the brand yellow, like the app bar (#235)', () => {
  const colour = (key: string) => new RegExp(`${key}: '([^']+)'`).exec(read('vite.config.ts'))![1];
  expect(colour('background_color')).toBe(colour('theme_color'));
});

test('startup images are not precached for every rider (#235)', () => {
  expect(read('vite.config.ts')).toMatch(/globIgnores: \[[^\]]*'splash\/\*\*'/);
});
