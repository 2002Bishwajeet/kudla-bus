import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { plan } from '../src/routing/plan';
import { rides } from '../src/trip';
import { en, evidenceBoth, KAIKAMBA, net, noWebGL, quietStops, startTrip, STATE_BANK, stillMap } from './helpers';

const stop = (id: string) => net.stops.find((s) => s.id === id)!;
const coords = (id: string) => ({ latitude: stop(id).lat, longitude: stop(id).lon });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:trip')!));
const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });

test.use({ permissions: ['geolocation', 'notifications'], geolocation: coords(STATE_BANK) });

test('the home-screen banner on a screen other than Nearby', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone-webkit', 'The banner shows on iOS only');
  await page.goto('./#/plan');
  await expect(page.getByText(en['plan.pickTo'])).toBeVisible();
  await expect(page.getByRole('button', { name: en['action.gotIt'] })).toBeVisible();
  await evidenceBoth(page, testInfo, 'ios-banner-plan');
});

/** Walks the trip through boarding, riding and the get-off stop, with a screenshot at each. */
async function phases(page: Page, context: BrowserContext, testInfo: Parameters<typeof evidenceBoth>[1], name: string, settle?: () => Promise<void>) {
  test.skip(!option || option.changes > 0, 'No direct bus from State Bank to Katipalla Kaikamba');
  const ids = rides(option)[0].stopIds;
  const quiet = quietStops(ids);
  test.skip(!quiet.length, 'Every stop on the ride is within the alert radius');
  const exit = stop(ids[ids.length - 1]);

  await context.setGeolocation({ latitude: exit.lat + 0.05, longitude: exit.lon });
  await startTrip(page);
  await expect.poll(async () => (await saved(page)).phase).toBe('toBoard');
  await evidenceBoth(page, testInfo, `${name}-to-board`, settle);

  await context.setGeolocation(coords(quiet[quiet.length - 1].id));
  await expect.poll(async () => (await saved(page)).phase).toBe('onBoard');
  await evidenceBoth(page, testInfo, `${name}-on-board`, settle);

  await context.setGeolocation(coords(ids[ids.length - 2]));
  await expect.poll(async () => (await saved(page)).phase).toBe('nearGetOff');
  await evidenceBoth(page, testInfo, `${name}-near-get-off`, settle);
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
    await phases(page, context, testInfo, 'trip-map-landscape', () => stillMap(page.getByRole('main')));
  });
});
