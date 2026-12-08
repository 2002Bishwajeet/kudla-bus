import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { controlledByServiceWorker, en, net } from './helpers';

const route = net.routes.find((r) => r.number === '45C')!;

const MAP_FILES = /\/map\/|\/assets\/(map|maplibre-gl-worker)-/;
const sheet = (page: Page) => page.getByRole('dialog');
const offlineSection = (page: Page) =>
  page.locator('section', { has: page.getByRole('heading', { name: en['offlineMap.title'], exact: true }) });
const offlineNote = (page: Page) => offlineSection(page).locator('p[aria-live]');

test.skip(({ browserName }) => browserName !== 'chromium', 'Service-worker offline and the WebGL2 map run in Chromium');

const shootBoth = async (page: Page, testInfo: TestInfo, name: string) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await offlineSection(page).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.screenshot({ path: testInfo.outputPath(`${name}-${colorScheme}.png`), animations: 'disabled' });
  }
};

/** Streams the first chunk of each map file, then holds the rest until `releaseMap()` so the progress bar stays on screen. Reloads after release are not held. */
const holdMapDownloads = (page: Page) =>
  page.addInitScript((files) => {
    if (sessionStorage.getItem('mapReleased')) return;
    const real = window.fetch.bind(window);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    Object.assign(window, {
      releaseMap: () => {
        sessionStorage.setItem('mapReleased', '1');
        release();
      },
    });
    window.fetch = async (input, init) => {
      const res = await real(input, init);
      const href = input instanceof Request ? input.url : String(input);
      if (!new RegExp(files).test(href) || !res.body) return res;
      const reader = res.body.getReader();
      let first = true;
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (!first) await gate;
          first = false;
          const r = await reader.read();
          if (r.done) controller.close();
          else controller.enqueue(r.value);
        },
      });
      return new Response(body, res);
    };
  }, MAP_FILES.source);

test('after "Download offline map" the map renders in airplane mode with no failed map requests', async ({ page, context }, testInfo) => {
  test.slow();
  const shoot = testInfo.project.name === 'android-chromium';
  if (shoot) await holdMapDownloads(page);
  await page.goto('./');
  await controlledByServiceWorker(page);

  await page.goto('./#/settings');
  await expect(offlineNote(page)).toContainText(en['offlineMap.none']);
  if (shoot) await shootBoth(page, testInfo, 'settings-offline-map-none');
  await offlineSection(page).getByRole('button', { name: /^Download/ }).click();
  const progress = offlineSection(page).locator('progress');
  if (shoot) {
    await expect(progress).toBeVisible();
    await shootBoth(page, testInfo, 'settings-offline-map-downloading');
    await page.evaluate(() => (window as unknown as { releaseMap: () => void }).releaseMap());
  }
  await expect(offlineSection(page).getByRole('button', { name: en['offlineMap.remove'] })).toBeVisible({ timeout: 60_000 });
  await expect(offlineNote(page)).toContainText(en['offlineMap.ready'].split(' ·')[0]);

  if (shoot) await shootBoth(page, testInfo, 'settings-offline-map-ready');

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
  await offlineSection(page).getByRole('button', { name: /^Download/ }).click();
  await offlineSection(page).getByRole('button', { name: en['offlineMap.remove'] }).click({ timeout: 60_000 });
  await expect(offlineNote(page)).toContainText(en['offlineMap.none']);

  await page.goto(`./#/route/${route.id}`);
  await page.getByRole('main').getByRole('button', { name: en['map.show'] }).click();
  await expect(sheet(page).getByRole('status')).toHaveCount(0, { timeout: 20_000 });
  await page.keyboard.press('Escape');

  await page.goto('./#/settings');
  await expect(offlineNote(page)).toContainText(en['offlineMap.none']);
  await expect(offlineSection(page).getByRole('button', { name: /^Download/ })).toBeVisible();
  expect(errors).toEqual([]);
});
