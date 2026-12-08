import { expect, test, type Page } from '@playwright/test';
import { haversine } from '../src/routing/geo';
import type { Stop } from '../src/types';
import { evidence, STATE_BANK_BUS_STAND, en, BENGALURU, net, plate, searchDialog, serviceWorkerReady, stillMap, stopName } from './helpers';

const route = net.routes.find((r) => r.number === '45C')!;

const main = (page: Page) => page.getByRole('main');
const showMap = (page: Page) => main(page).getByRole('button', { name: en['map.show'] });
const sheet = (page: Page) => page.getByRole('dialog');
const MAP_FILES = /\/assets\/(map|maplibre-gl-worker)-|\/map\/style-/;

async function openRouteMap(page: Page) {
  await page.goto(`./#/route/${route.id}`);
  await showMap(page).click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator('canvas')).toBeVisible();
  await expect(sheet(page).getByRole('status')).toHaveCount(0, { timeout: 20_000 });
}

test.describe('with WebGL', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');

  test("a route's map opens in a sheet with the route, attribution and its stops", async ({ page }) => {
    await openRouteMap(page);
    const title = sheet(page).getByRole('heading', { level: 2 });
    await expect(title.getByRole('img', { name: plate(route.number), exact: true })).toBeVisible();
    await expect(title).toContainText(`${stopName(route.from)} → ${stopName(route.to)}`);
    await expect(sheet(page)).toContainText(en['attr.osm']);
    await expect(sheet(page)).toContainText(en['attr.map']);

    const handle = sheet(page).getByRole('button', { name: en['sheet.handle'] });
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await handle.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    await expect(sheet(page).getByRole('listitem')).toHaveCount(route.stopIds.length);
    await expect(sheet(page).getByRole('listitem').first()).toHaveText(stopName(route.stopIds[0]));
    await handle.press('Enter');
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
  });

  test('the sheet keeps focus while open; Escape and Close dismiss it', async ({ page }) => {
    await openRouteMap(page);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog'))).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await expect(showMap(page)).toBeFocused();

    await showMap(page).click();
    await sheet(page).getByRole('button', { name: en['action.close'] }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(main(page).getByRole('list', { name: en['route.stops'] }).getByRole('listitem')).toHaveCount(route.stopIds.length);
  });

  test('the attribution collapses by itself after 4 s; a tap anywhere on its 48 px target brings it back (#138)', async ({ page }) => {
    await openRouteMap(page);
    const toggle = sheet(page).locator('.maplibregl-ctrl-attrib-button');
    const credits = sheet(page).getByText(en['attr.osm']);
    await expect(credits).toBeVisible();
    await expect(credits).toBeHidden({ timeout: 10_000 });

    const box = (await toggle.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2 + 20, box.y + box.height / 2 + 20);
    await expect(credits).toBeVisible();
  });

  test('a map chunk that is gone after a deploy offers the update snackbar, not an error', async ({ page }) => {
    await page.route(/\/assets\/map-[^/]+\.js$/, (r) => r.fulfill({ status: 404 }));
    await page.goto(`./#/route/${route.id}`);
    await showMap(page).click();

    await expect(page.locator('.snackbar')).toContainText(en['pwa.updated']);
    await expect(page.locator('.snackbar').getByRole('button', { name: en['action.reload'] })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByText(en['map.failed'])).toHaveCount(0);
  });

  test.describe('my location', () => {
    // Not a stop: its coordinates appear in no other map data.
    const HERE = { latitude: 12.871234, longitude: 74.843217 };
    test.use({ geolocation: HERE, permissions: ['geolocation'] });

    test('a fix that lands while the map chunk is still loading is drawn once the map is ready', async ({ page }) => {
      await page.addInitScript(() => {
        const sent: string[] = [];
        Object.assign(window, { toWorkers: sent });
        const plain = (_: string, v: unknown) =>
          typeof v === 'bigint' ? String(v) : v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? undefined : v;
        const post = Worker.prototype.postMessage as (this: Worker, ...args: unknown[]) => void;
        Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
          sent.push(JSON.stringify(args[0], plain));
          post.apply(this, args);
        };
      });
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(/\/assets\/map-[^/]+\.js$/, async (r) => {
        await held;
        await r.continue();
      });

      await page.goto(`./#/route/${route.id}`);
      await showMap(page).click();
      await expect(sheet(page).getByRole('status')).toHaveText(en['state.loading']);
      await expect.poll(() => page.evaluate(() => localStorage.getItem('mb:v1:lastfix'))).toContain(String(HERE.latitude));
      release();
      await expect(sheet(page).getByRole('status')).toHaveCount(0, { timeout: 20_000 });

      const here = `[${HERE.longitude},${HERE.latitude}]`;
      await expect
        .poll(() => page.evaluate((p) => (window as unknown as { toWorkers: string[] }).toWorkers.some((m) => m.includes(p)), here))
        .toBe(true);
    });
  });

  test.describe('from a Nearby stop card', () => {
    test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

    test('the sheet stays open and modal when the card that opened it goes away', async ({ page, context }) => {
      await page.goto('./');
      await showMap(page).first().click();
      await expect(sheet(page)).toBeVisible();

      await context.setGeolocation(BENGALURU);
      await expect(page.locator('main .stop-card')).toHaveCount(0);
      await expect(sheet(page)).toBeVisible();
      expect(await sheet(page).evaluate((d) => d.matches(':modal') && !d.closest('main'))).toBe(true);

      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
    });
  });

  test.describe('centre on me', () => {
    const control = (page: Page, key: string) => sheet(page).getByRole('button', { name: en[key], exact: true });
    const prompts = (page: Page) => page.evaluate(() => (window as unknown as { prompts: { watch: number; motion: number } }).prompts);

    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        const calls = { watch: 0, motion: 0 };
        Object.assign(window, { prompts: calls });
        Object.assign(DeviceOrientationEvent, { requestPermission: () => (calls.motion++, Promise.resolve('granted')) });
      });
    });

    async function fakeGeolocation(page: Page, deny: boolean) {
      await page.addInitScript((deny) => {
        const calls = (window as unknown as { prompts: { watch: number } }).prompts;
        const watch = (_ok: unknown, err?: (e: { code: number; message: string }) => void) => {
          calls.watch++;
          if (deny) setTimeout(() => err?.({ code: 1, message: 'User denied Geolocation' }));
          return 1;
        };
        Object.defineProperty(navigator, 'geolocation', {
          configurable: true,
          value: { watchPosition: watch, getCurrentPosition: watch, clearWatch() {} },
        });
      }, deny);
    }

    test('opening the map never asks; a tap asks for location and says why', async ({ page }, testInfo) => {
      await fakeGeolocation(page, false);
      await openRouteMap(page);
      expect(await prompts(page)).toEqual({ watch: 0, motion: 0 });

      await control(page, 'map.centre').click();
      await expect(sheet(page).getByRole('status')).toHaveText(en['location.mapWhy']);
      expect(await prompts(page)).toEqual({ watch: 1, motion: 0 });
      if (testInfo.project.name === 'android-chromium') {
        await page.screenshot({ path: testInfo.outputPath('map-locate-why-light.png') });
      }
    });

    test('after a denial, a tap shows how to turn it on and Try again', async ({ page }, testInfo) => {
      await fakeGeolocation(page, true);
      await openRouteMap(page);
      await control(page, 'map.centre').click();
      const help = sheet(page).getByRole('region', { name: en['location.offTitle'] });
      await expect(help).toBeVisible();
      await expect(help.getByText(en['location.howOn'])).toBeVisible();
      await expect(help.getByRole('button', { name: en['action.retry'] })).toBeVisible();
      if (testInfo.project.name === 'android-chromium') {
        await page.screenshot({ path: testInfo.outputPath('map-locate-off-light.png') });
      }
    });
  });

  test.describe('approximate stops (#101)', () => {
    const nearest = (a: Stop) => Math.min(...net.stops.filter((b) => b !== a).map((b) => haversine(a, b)));
    const [lonely] = net.stops.filter((s) => s.approx).sort((a, b) => nearest(b) - nearest(a));
    const onRoute = net.routes.find((r) => r.stopIds.some((id) => !!net.stops.find((s) => s.id === id)!.approx))!;
    const EDGES = { top: 48, right: 96, bottom: 112, left: 96 };
    const near = (north: number) => ({ latitude: lonely.lat + north, longitude: lonely.lon });
    test.use({ geolocation: near(0.001), permissions: ['geolocation'] });

    test('Nearby says how far, without "about"; the map draws an area, and a tap on it explains, with Google Maps and I am here', async ({ page, context }, testInfo) => {
      for (const colorScheme of ['light', 'dark'] as const) {
        await context.setGeolocation(near(0.001));
        await page.emulateMedia({ colorScheme });
        await page.goto('./');
        const card = main(page).locator('.stop-card').filter({ hasText: lonely.name.en });
        await expect(card.locator('.stop-card-meta')).toHaveText(/^\d[\d,.]*\s?k?m\b/);
        await card.getByRole('button', { name: en['map.show'] }).click();
        await stillMap(sheet(page));

        const map = (await sheet(page).locator('canvas').boundingBox())!;
        await page.mouse.click(
          map.x + EDGES.left + (map.width - EDGES.left - EDGES.right) / 2,
          map.y + EDGES.top + (map.height - EDGES.top - EDGES.bottom) / 2,
        );
        const explain = sheet(page).getByRole('region', { name: lonely.name.en });
        await expect(explain).toContainText(en['route.approx']);
        await expect(explain.getByRole('link', { name: `${en['maps.find']}: ${lonely.name.en}` })).toHaveAttribute(
          'href',
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lonely.name.en} bus stop Mangaluru`).replace(/%20/g, '+')}`,
        );
        const here = explain.getByRole('button', { name: en['here.button'] });
        await here.click();
        await expect(here).toHaveAttribute('aria-expanded', 'true');
        // Chromium gives a watchPosition started while Nearby's watch runs no fix until the position changes.
        await context.setGeolocation(near(0.0011));
        await expect(explain.getByRole('link', { name: en['here.send'] })).toHaveAttribute('href', /template=stop-location\.yml/);
        await page.screenshot({ path: testInfo.outputPath(`map-approx-stop-${colorScheme}.png`) });

        await explain.getByRole('button', { name: en['action.close'] }).click();
        await expect(explain).toHaveCount(0);

        await sheet(page).getByRole('button', { name: en['sheet.handle'] }).click();
        const listed = sheet(page).locator('.sheet-stops').getByRole('button', { name: lonely.name.en });
        await expect(sheet(page).locator('.sheet-stops')).toContainText(en['route.approx']);
        await listed.click();
        await expect(explain).toBeFocused();
        await expect(listed).toHaveAttribute('aria-expanded', 'true');
        await explain.getByRole('button', { name: en['action.close'] }).click();
        await expect(explain).toHaveCount(0);
        await expect(listed).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(sheet(page)).toHaveCount(0);

        await page.goto(`./#/route/${onRoute.id}`);
        await showMap(page).click();
        await stillMap(sheet(page));
        await page.screenshot({ path: testInfo.outputPath(`map-approx-route-${colorScheme}.png`) });
        await page.keyboard.press('Escape');
        await expect(sheet(page)).toHaveCount(0);
      }
    });

    test.describe('when the map cannot draw (#116)', () => {
      test.use({ serviceWorkers: 'block' });

      test("the sheet's list still explains an approximate stop, and says what I am here does with location", async ({ page }) => {
        const stop = net.stops.find((s) => s.approx && onRoute.stopIds.includes(s.id))!;
        await page.route(/\/map\/style-/, (r) => r.fulfill({ status: 503 }));
        await page.goto(`./#/route/${onRoute.id}`);
        await showMap(page).click();
        await expect(sheet(page).getByText(en['map.failed'])).toBeVisible();

        await sheet(page).getByRole('button', { name: en['sheet.handle'] }).click();
        await sheet(page).locator('.sheet-stops').getByRole('button', { name: stop.name.en, exact: true }).first().click();
        const explain = sheet(page).getByRole('region', { name: stop.name.en, exact: true });
        await expect(explain).toBeFocused();
        await expect(explain.getByRole('link', { name: `${en['maps.find']}: ${stop.name.en}` })).toBeVisible();
        await expect(explain).not.toContainText(en['here.privacy']);
        await explain.getByRole('button', { name: en['here.button'] }).click();
        await expect(explain).toContainText(en['here.privacy']);
      });
    });

    test('search says how far to an approximate stop, without "about"', async ({ page }) => {
      await page.goto('./');
      await expect(main(page).locator('.stop-card').filter({ hasText: lonely.name.en })).toBeVisible();
      await page.getByRole('button', { name: en['search.hint'] }).click();
      await searchDialog(page).getByRole('searchbox', { name: en['search.hint'] }).fill(lonely.name.en);
      const row = searchDialog(page).getByRole('region', { name: en['search.stops'] }).getByRole('button').filter({ hasText: lonely.name.en });
      await expect(row.locator('.list-item-supporting')).toHaveText(/^\d[\d,.]*\s?k?m$/);
    });
  });

  test('evidence screenshots: map sheet', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken at Pixel 5 only');
    test.slow();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await openRouteMap(page);
      await evidence(page, testInfo, `map-sheet-${colorScheme}`);
      await expect(sheet(page).getByText(en['attr.osm'])).toBeHidden({ timeout: 10_000 });
      await evidence(page, testInfo, `map-sheet-credits-collapsed-${colorScheme}`);
      await sheet(page).getByRole('button', { name: en['sheet.handle'] }).click();
      await evidence(page, testInfo, `map-sheet-expanded-${colorScheme}`);
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
    }
  });
});

test.describe('without WebGL', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
        return String(args[0]).startsWith('webgl') ? null : getContext.apply(this, args);
      } as typeof getContext;
    });
  });

  test('a note replaces the Show map button, the list stays, and the map chunk never loads (#138)', async ({ page, context }, testInfo) => {
    const mapRequests: string[] = [];
    // Service-worker requests (the precache) are reported on the context, not the page.
    context.on('request', (r) => {
      if (MAP_FILES.test(r.url())) mapRequests.push(r.url());
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`./#/route/${route.id}`);
      await expect(main(page).getByText(en['map.unsupported'])).toBeVisible();
      await expect(showMap(page)).toHaveCount(0);
      await expect(sheet(page)).toHaveCount(0);
      await expect(main(page).getByRole('list', { name: en['route.stops'] }).getByRole('listitem')).toHaveCount(route.stopIds.length);
      if (testInfo.project.name === 'android-chromium') {
        await evidence(page, testInfo, `map-no-webgl-${colorScheme}`);
      }
    }
    await serviceWorkerReady(page);
    expect(mapRequests).toEqual([]);
  });
});
