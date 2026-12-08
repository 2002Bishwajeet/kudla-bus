import { expect, test, type Page } from '@playwright/test';
import { evidence, evidenceBoth, controlledByServiceWorker, en, fill } from './helpers';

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
  await controlledByServiceWorker(page);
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
    await evidence(page, testInfo, `offline-plan-${colorScheme}`);
  }
});

test('a first visit without network says to open once online', async ({ page }, testInfo) => {
  await page.route('**/data/network.json', (route) => route.abort());
  await page.goto('./#/plan');
  await expect(page.getByText(en['state.offlineFirst'])).toBeVisible();
  await expect(page.getByRole('button', { name: en['action.retry'] })).toBeVisible();
  if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'offline-first');
});

test('the home-screen banner shows once, on iOS only', async ({ page }, testInfo) => {
  const banner = page.getByText(fill('pwa.iosInstall', { icon: '' }));
  await page.goto('./');
  await expect(nav(page)).toBeVisible();

  if (testInfo.project.name !== 'iphone-webkit') {
    await expect(banner).toHaveCount(0);
    return;
  }

  await expect(banner).toBeVisible();
  await expect(banner.locator('svg'), 'the Share icon sits in the sentence').toHaveCount(1);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await evidence(page, testInfo, `ios-banner-${colorScheme}`);
  }

  await page.getByRole('button', { name: en['action.gotIt'] }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(nav(page)).toBeVisible();
  await expect(banner).toHaveCount(0);
});
