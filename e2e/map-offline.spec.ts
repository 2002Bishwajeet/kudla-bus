import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Network } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');
const route = net.routes.find((r) => r.number === '37A')!;

const MAP_FILES = /\/map\/|\/assets\/(map|maplibre-gl-worker)-/;
const sheet = (page: Page) => page.getByRole('dialog');
const offlineSection = (page: Page) =>
  page.locator('section', { has: page.getByRole('heading', { name: en['offlineMap.title'], exact: true }) });
const offlineNote = (page: Page) => offlineSection(page).locator('p[aria-live]');

test.skip(({ browserName }) => browserName !== 'chromium', 'Service-worker offline and the WebGL2 map run in Chromium');

test('after "Download offline map" the map renders in airplane mode with no failed map requests', async ({ page, context }, testInfo) => {
  test.slow();
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await page.goto('./#/settings');
  await expect(offlineNote(page)).toContainText(en['offlineMap.none'].split(' ·')[0]);
  await offlineSection(page).getByRole('button', { name: en['offlineMap.download'] }).click();
  await expect(offlineSection(page).getByRole('button', { name: en['offlineMap.remove'] })).toBeVisible({ timeout: 60_000 });
  await expect(offlineNote(page)).toContainText(en['offlineMap.ready'].split(' ·')[0]);

  const shoot = testInfo.project.name === 'android-chromium';
  if (shoot) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: testInfo.outputPath(`settings-offline-map-ready-${colorScheme}.png`), fullPage: true });
    }
  }

  const failed: string[] = [];
  // Service-worker requests are reported on the context, not the page.
  context.on('requestfailed', (r) => {
    if (MAP_FILES.test(r.url())) failed.push(r.url());
  });
  await context.setOffline(true);
  await page.goto(`./#/route/${route.id}`);
  await page.reload();

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.getByRole('main').getByRole('button', { name: en['map.show'] }).click();
    await expect(sheet(page).locator('canvas')).toBeVisible();
    await expect(sheet(page).getByRole('status')).toHaveCount(0, { timeout: 20_000 });
    if (shoot) {
      // Not fullPage: Playwright grows the viewport to the page height, which stretches the full-screen map.
      await page.screenshot({ path: testInfo.outputPath(`map-offline-${colorScheme}.png`) });
    }
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
  }
  expect(failed).toEqual([]);
});

test('after "Remove offline map" Settings says not downloaded, even once the map is viewed online again', async ({ page }) => {
  test.slow();
  const errors: Error[] = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await page.goto('./#/settings');
  await offlineSection(page).getByRole('button', { name: en['offlineMap.download'] }).click();
  await offlineSection(page).getByRole('button', { name: en['offlineMap.remove'] }).click({ timeout: 60_000 });
  await expect(offlineNote(page)).toContainText(en['offlineMap.none'].split(' ·')[0]);

  await page.goto(`./#/route/${route.id}`);
  await page.getByRole('main').getByRole('button', { name: en['map.show'] }).click();
  await expect(sheet(page).getByRole('status')).toHaveCount(0, { timeout: 20_000 });
  await page.keyboard.press('Escape');

  await page.goto('./#/settings');
  await expect(offlineNote(page)).toContainText(en['offlineMap.none'].split(' ·')[0]);
  await expect(offlineSection(page).getByRole('button', { name: en['offlineMap.download'] })).toBeVisible();
  expect(errors).toEqual([]);
});
