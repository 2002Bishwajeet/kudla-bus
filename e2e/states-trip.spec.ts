import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { coords, en, evidenceBoth, noWebGL, ridePhases, saved, shootPhases, startTrip, STATE_BANK } from './helpers';

test.use({ permissions: ['geolocation', 'notifications'], geolocation: coords(STATE_BANK) });

test('the home-screen banner on a screen other than Nearby', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-webkit', 'The banner shows on iOS only');
  await page.goto('./#/plan');
  await expect(page.getByText(en['plan.pickTo'])).toBeVisible();
  await expect(page.getByRole('button', { name: en['action.gotIt'] })).toBeVisible();
  await evidenceBoth(page, testInfo, 'ios-banner-plan');
});

async function phases(page: Page, context: BrowserContext, testInfo: Parameters<typeof evidenceBoth>[1], name: string) {
  const { walking, phases } = ridePhases();

  await context.setGeolocation({ latitude: walking.lat, longitude: walking.lon });
  await page.addInitScript(() => localStorage.setItem('mb:v1:iosBanner', 'true'));
  await startTrip(page);
  for (const [phaseName, at, phase] of phases) {
    await context.setGeolocation({ latitude: at.lat, longitude: at.lon });
    await expect.poll(async () => (await saved(page)).phase).toBe(phase);
    await evidenceBoth(page, testInfo, `${name}-${phaseName}`);
  }
}

test('the list layout through boarding, riding and the get-off alert', async ({ page, context }, testInfo) => {
  await noWebGL(page);
  await phases(page, context, testInfo, 'trip-list-phone');
});

test.describe('landscape phone', () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test('the list layout through the phases', async ({ page, context }, testInfo) => {
    await noWebGL(page);
    await phases(page, context, testInfo, 'trip-list-landscape');
  });

  test('the map-first sheet through the phases', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'The WebGL map runs in Chromium');
    test.slow();
    await shootPhases(page, context, testInfo, 'trip-map-landscape');
  });
});
