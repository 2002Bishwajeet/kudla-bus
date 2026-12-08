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

async function openRouteMap(page: Page) {
  await page.goto(`./#/route/${route.id}`);
  await showMap(page).click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator('canvas')).toBeVisible();
  // "Loading…" stays until MapLibre has drawn its first complete frame.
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
    await expect(main(page).getByRole('list', { name: en['route.stops'] }).getByRole('link')).toHaveCount(route.stopIds.length);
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

  test('the toggle explains, the list stays, and the map chunk never loads', async ({ page }, testInfo) => {
    const mapRequests: string[] = [];
    page.on('request', (r) => {
      if (!r.serviceWorker() && MAP_FILES.test(r.url())) mapRequests.push(r.url());
    });

    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`./#/route/${route.id}`);
      await showMap(page).click();
      await expect(main(page).getByRole('status')).toHaveText(en['map.noWebgl']);
      await expect(showMap(page)).toBeVisible();
      await expect(sheet(page)).toHaveCount(0);
      await expect(main(page).getByRole('list', { name: en['route.stops'] }).getByRole('link')).toHaveCount(route.stopIds.length);
      if (testInfo.project.name === 'android-chromium') {
        await page.screenshot({ path: testInfo.outputPath(`map-no-webgl-${colorScheme}.png`), fullPage: true });
      }
    }
    expect(mapRequests).toEqual([]);
  });
});
