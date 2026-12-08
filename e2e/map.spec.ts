import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Network } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');

const route = net.routes.find((r) => r.number === '37A')!;
const stopName = (id: string) => net.stops.find((s) => s.id === id)!.name.en;
const plate = en['route.plate'].replace('{number}', route.number);

const main = (page: Page) => page.getByRole('main');
const showMap = (page: Page) => main(page).getByRole('button', { name: en['map.show'] });
const sheet = (page: Page) => page.getByRole('dialog');
const MAP_FILES = /\/assets\/(map|maplibre-gl-worker)-|\/map\/style-/;

// The service bus stand at State Bank, Hampankatta, and Bengaluru, far from every stop.
const BUS_STAND = { latitude: 12.86317, longitude: 74.83735 };
const FAR_AWAY = { latitude: 12.9716, longitude: 77.5946 };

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
    await expect(title.getByRole('img', { name: plate, exact: true })).toBeVisible();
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

  test('once the attribution collapses, a tap anywhere on its 48 px target brings it back', async ({ page }) => {
    await openRouteMap(page);
    const toggle = sheet(page).locator('.maplibregl-ctrl-attrib-button');
    const credits = sheet(page).getByText(en['attr.osm']);
    await expect(credits).toBeVisible();
    await toggle.click();
    await expect(credits).toBeHidden();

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
    test.use({ geolocation: BUS_STAND, permissions: ['geolocation'] });

    test('the sheet stays open and modal when the card that opened it goes away', async ({ page, context }) => {
      await page.goto('./');
      await showMap(page).first().click();
      await expect(sheet(page)).toBeVisible();

      await context.setGeolocation(FAR_AWAY);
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

    test.describe('on a trip', () => {
      test.use({ geolocation: { ...BUS_STAND, accuracy: 40 }, permissions: ['geolocation'] });

      async function openTripMap(page: Page) {
        await page.goto('./#/plan?to=stop:katipalla-kaikamba&from=stop:state-bank');
        await main(page).getByRole('article').first().getByRole('button', { name: en['trip.start'] }).click();
        await expect(page).toHaveURL(/#\/trip$/);
        await expect(main(page).getByRole('button', { name: en['trip.end'] })).toBeVisible();
        await showMap(page).click();
        await expect(control(page, 'map.showDirection')).toBeVisible({ timeout: 20_000 });
      }

      test('the map follows me; a pan stops it, the button resumes it, and only its tap asks for motion', async ({ page }) => {
        await openTripMap(page);
        expect((await prompts(page)).motion).toBe(0);

        const box = (await sheet(page).locator('canvas').boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 3 + 60, { steps: 8 });
        await page.mouse.up();
        await expect(control(page, 'map.centre')).toBeVisible();

        await control(page, 'map.centre').click();
        await control(page, 'map.showDirection').click();
        await expect(control(page, 'map.hideDirection')).toBeVisible();
        expect((await prompts(page)).motion).toBe(1);
      });

      const mapPixels = (page: Page) => sheet(page).locator('canvas').screenshot();

      async function stillMap(page: Page) {
        let last: Buffer = Buffer.alloc(0);
        await expect
          .poll(
            async () => {
              const next = await mapPixels(page);
              const same = next.equals(last);
              last = next;
              return same;
            },
            { timeout: 20_000 },
          )
          .toBe(true);
        return last;
      }

      test('evidence screenshots: dot, accuracy halo and centre-on-me on the trip map', async ({ page, context }, testInfo) => {
        test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken at Pixel 5 only');
        test.slow();
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
          await openTripMap(page);
          const withoutHalo = await stillMap(page);
          // Chromium hands an emulated fix only to the watches open when it is set. The trip screen's watch
          // took it, so the map's own watch draws the accuracy halo only from the next fix.
          await context.setGeolocation({ ...BUS_STAND, accuracy: 40 });
          await expect.poll(async () => (await mapPixels(page)).equals(withoutHalo), { timeout: 10_000 }).toBe(false);
          await page.screenshot({ path: testInfo.outputPath(`map-trip-follow-${colorScheme}.png`) });
          await page.keyboard.press('Escape');
          await expect(sheet(page)).toHaveCount(0);
          await main(page).getByRole('button', { name: en['trip.end'] }).click();
          await expect(page).not.toHaveURL(/#\/trip$/);
        }
      });
    });
  });

  test('evidence screenshots: map sheet', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken at Pixel 5 only');
    test.slow();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await openRouteMap(page);
      // Not fullPage: Playwright grows the viewport to the page height, which stretches the full-screen map.
      await page.screenshot({ path: testInfo.outputPath(`map-sheet-${colorScheme}.png`) });
      await sheet(page).getByRole('button', { name: en['sheet.handle'] }).click();
      await page.screenshot({ path: testInfo.outputPath(`map-sheet-expanded-${colorScheme}.png`) });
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

  test('the toggle explains, the list stays, and the map chunk never loads', async ({ page, context }, testInfo) => {
    const mapRequests: string[] = [];
    // Service-worker requests (the precache) are reported on the context, not the page.
    context.on('request', (r) => {
      if (MAP_FILES.test(r.url())) mapRequests.push(r.url());
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`./#/route/${route.id}`);
      await showMap(page).click();
      await expect(main(page).getByRole('status')).toHaveText(en['map.noWebgl']);
      await expect(showMap(page)).toBeVisible();
      await expect(sheet(page)).toHaveCount(0);
      await expect(main(page).getByRole('list', { name: en['route.stops'] }).getByRole('listitem')).toHaveCount(route.stopIds.length);
      if (testInfo.project.name === 'android-chromium') {
        await page.screenshot({ path: testInfo.outputPath(`map-no-webgl-${colorScheme}.png`), fullPage: true });
      }
    }
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    expect(mapRequests).toEqual([]);
  });
});
