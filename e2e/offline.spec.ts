import { expect, test, type Page } from '@playwright/test';
import { evidence, evidenceBoth, controlledByServiceWorker, en, fill, searchDialog, serviceWorkerReady } from './helpers';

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

const SHETTY_LUNCH_HOME = 'w1567295893';

const toField = (page: Page) => page.getByRole('button', { name: new RegExp(`^${en['plan.to']} shetty lunch home$`, 'i') });

async function searchPlace(page: Page, text: string) {
  await page.getByRole('button', { name: en['search.hint'] }).click();
  const dialog = searchDialog(page);
  await dialog.getByRole('searchbox', { name: en['search.hint'] }).fill(text);
  return dialog.getByRole('region', { name: en['search.places'] }).getByRole('button', { name: /shetty lunch home/i });
}

test('a place from places.json is found offline after the first visit (#203)', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'android-chromium', 'Service-worker offline runs in Chromium');

  await page.goto('./');
  await expect(await searchPlace(page, 'shetty lunch')).toBeVisible();
  await serviceWorkerReady(page);

  await context.setOffline(true);
  await page.reload();
  const found = await searchPlace(page, 'shetty lunch home');
  await expect(found).toBeVisible();
  await found.click();
  await expect(page).toHaveURL(new RegExp(`#/plan\\?to=place:${SHETTY_LUNCH_HOME}`));
  await expect(toField(page)).toBeVisible();
});

test('Enter on an exact place name picks the place, not a fuzzy stop listed above it (#203)', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: en['search.hint'] }).click();
  const dialog = searchDialog(page);
  const box = dialog.getByRole('searchbox', { name: en['search.hint'] });
  await box.fill('Nodu temple');
  await expect(dialog.getByRole('region', { name: en['search.places'] }).getByRole('button', { name: /^nodu temple/i })).toBeVisible();
  await expect(dialog.getByRole('region', { name: en['search.stops'] })).toBeVisible();
  await box.press('Enter');
  await expect(page).toHaveURL(/#\/plan\?to=place:n13506027962$/);
});

test('a plan link to a place that places.json cannot load says so, not an empty planner (#203)', async ({ page }) => {
  await page.route('**/data/places.json', (route) => route.abort());
  await page.goto(`./#/plan?to=place:${SHETTY_LUNCH_HOME}`);
  await expect(page.getByText(en['state.offlineFirst'])).toBeVisible();
  await expect(page.getByText(en['plan.pickTo'])).toHaveCount(0);

  await page.unroute('**/data/places.json');
  await page.getByRole('button', { name: en['action.retry'] }).click();
  await expect(toField(page)).toBeVisible();
});

test('a recent place from places.json shows on first open of search, before the file loads (#203)', async ({ page }) => {
  await page.route('**/data/places.json', (route) => route.abort());
  await page.addInitScript((id) => localStorage.setItem('mb:v1:recents', JSON.stringify([{ kind: 'place', id, label: 'Shetty Lunch Home' }])), SHETTY_LUNCH_HOME);
  await page.goto('./');
  await page.getByRole('button', { name: en['search.hint'] }).click();
  const recent = searchDialog(page).getByRole('region', { name: en['search.recent'] });
  await expect(recent.getByRole('button', { name: /shetty lunch home/i })).toBeVisible();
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
