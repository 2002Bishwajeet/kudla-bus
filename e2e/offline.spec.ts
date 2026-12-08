import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const en: Record<string, string> = JSON.parse(readFileSync(join(process.cwd(), 'src/i18n/en.json'), 'utf8'));
const nav = (page: Page) => page.getByRole('navigation');
const RECENT = [{ kind: 'route', id: '37A', label: '37A' }];

/** The screen finished loading network.json and shows content, not the offline-first error. */
async function expectScreen(page: Page) {
  await expect(page.locator('main[aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByText(en['state.offlineFirst'])).toHaveCount(0);
  await expect(page.locator('main > *').first()).toBeVisible();
}

test('every screen works offline after the first visit', async ({ page, context }, testInfo) => {
  // Playwright supports service-worker networking fully only in Chromium; WebKit offline reloads are not reliable there.
  test.skip(testInfo.project.name !== 'android-chromium', 'Service-worker offline runs in Chromium');

  await page.goto('./');
  // First visit: the worker installs and precaches; it controls the page from the next load.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.evaluate((r) => localStorage.setItem('mb:v1:recents', JSON.stringify(r)), RECENT);

  await context.setOffline(true);
  await page.reload();
  await expectScreen(page);

  for (const key of ['nav.nearby', 'nav.routes', 'nav.plan']) {
    const tab = nav(page).getByRole('link', { name: en[key] });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await expectScreen(page);
  }

  // Live search runs on the index inside network.json: it comes from the precache.
  expect(await page.evaluate(() => fetch('data/network.json').then((r) => r.ok))).toBe(true);
  // Recents survive the offline reload.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:recents') || '[]'))).toEqual(RECENT);

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectScreen(page);
    await page.screenshot({ path: testInfo.outputPath(`offline-plan-${colorScheme}.png`), fullPage: true });
  }
});

test('a first visit without network says to open once online', async ({ page }) => {
  await page.route('**/data/network.json', (route) => route.abort());
  await page.goto('./#/plan');
  await expect(page.getByText(en['state.offlineFirst'])).toBeVisible();
  await expect(page.getByRole('button', { name: en['action.retry'] })).toBeVisible();
});

test('the home-screen banner shows once, on iOS only', async ({ page }, testInfo) => {
  const banner = page.getByText(en['pwa.iosInstall']);
  await page.goto('./');
  await expect(nav(page)).toBeVisible();

  if (testInfo.project.name !== 'iphone-webkit') {
    await expect(banner).toHaveCount(0);
    return;
  }

  await expect(banner).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: testInfo.outputPath(`ios-banner-${colorScheme}.png`), fullPage: true });
  }

  await page.getByRole('button', { name: en['action.gotIt'] }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(nav(page)).toBeVisible();
  await expect(banner).toHaveCount(0);
});
