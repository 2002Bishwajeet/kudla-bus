import { expect, test, type Page } from '@playwright/test';
import {
  cards,
  DESKTOP,
  en,
  evidence,
  planEnd,
  searchDialog,
  STATE_BANK,
  STATE_BANK_BUS_STAND,
  stillMap,
  stopName,
} from './helpers';

const NOTHING = 'zzzzqq';
const TEMPLE = 'Kadri Manjunath Temple';
const PHOTON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [74.8561, 12.8889] },
      properties: { name: TEMPLE, street: 'Kadri Road', city: 'Mangaluru' },
    },
  ],
};

const FRAMED_CITY_CENTRE = { lat: 12.88, lon: 74.86 };
const SPOT = /place:%4012\.\d{5}%2C74\.\d{5}/;

const box = (page: Page) => searchDialog(page).getByRole('searchbox', { name: en['search.hint'] });
const action = (page: Page, key: string) => searchDialog(page).getByRole('button', { name: new RegExp(`^${en[key]}`) });

async function openMapPick(page: Page) {
  await action(page, 'search.onMap').click();
  await expect(searchDialog(page).getByRole('heading', { name: en['search.onMap'] })).toBeVisible();
  await stillMap(searchDialog(page));
}

async function useThisSpot(page: Page) {
  const entries = await page.evaluate(() => history.length);
  await searchDialog(page).getByRole('button', { name: en['search.useSpot'] }).click();
  await expect(searchDialog(page)).toBeHidden();
  expect(await page.evaluate(() => history.length)).toBe(entries);
}

async function searchTo(page: Page, text: string) {
  await page.goto(`./#/plan?from=stop:${STATE_BANK}`);
  await planEnd(page, 'plan.to').click();
  await box(page).fill(text);
}

test('nothing offline: Search online, Paste a location and Choose on map; online finds OpenStreetMap places', async ({
  page,
}, testInfo) => {
  const asked: string[] = [];
  await page.route('https://photon.komoot.io/**', (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('q')!);
    return route.fulfill({ json: PHOTON });
  });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await searchTo(page, NOTHING);
    await expect(searchDialog(page).getByText(en['search.none'])).toBeVisible();
    await expect(action(page, 'search.online')).toBeVisible();
    await expect(action(page, 'search.paste')).toBeVisible();
    if (testInfo.project.name === 'android-chromium') await expect(action(page, 'search.onMap')).toBeVisible();
    if (testInfo.project.name === 'android-chromium') await evidence(page, testInfo, `search-nothing-actions-${colorScheme}`);

    await action(page, 'search.online').click();
    const osm = searchDialog(page).getByRole('region', { name: en['search.osm'] });
    await expect(osm.getByRole('button', { name: new RegExp(TEMPLE) })).toBeVisible();
    if (testInfo.project.name === 'android-chromium') await evidence(page, testInfo, `search-online-${colorScheme}`);
    await osm.getByRole('button', { name: new RegExp(TEMPLE) }).click();
    await expect(planEnd(page, 'plan.to')).toContainText(TEMPLE);
  }
  expect(asked).toEqual([NOTHING, NOTHING]);
});

test('a failed online search says so and offers Search online again, and Photon never sees a short link', async ({ page }) => {
  const asked: string[] = [];
  await page.route('https://photon.komoot.io/**', (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('q')!);
    return route.fulfill({ status: 429, json: { message: 'busy' } });
  });
  await page.route('**/resolve?**', (route) => route.fulfill({ status: 404, json: { error: 'no location in the link' } }));
  await searchTo(page, NOTHING);
  await action(page, 'search.online').click();
  await expect(searchDialog(page).getByText(en['search.osmFailed'])).toBeVisible();
  await expect(searchDialog(page).getByText(en['search.osmNone'])).toHaveCount(0);
  await expect(action(page, 'search.online')).toBeVisible();

  await box(page).fill('https://maps.app.goo.gl/AbCd123');
  await expect(searchDialog(page).getByText(en['search.linkFailed'])).toBeVisible();
  await expect(action(page, 'search.online')).toHaveCount(0);
  expect(asked).toEqual([NOTHING]);
});

test('offline, only Paste a location and Choose on map show', async ({ page, context }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('mb:v1:offlineMap', JSON.stringify(Date.now())));
  await page.goto(`./#/plan?from=stop:${STATE_BANK}`);
  await context.setOffline(true);
  await planEnd(page, 'plan.to').click();
  await box(page).fill(NOTHING);
  await expect(action(page, 'search.paste')).toBeVisible();
  if (testInfo.project.name === 'android-chromium') await expect(action(page, 'search.onMap')).toBeVisible();
  await expect(action(page, 'search.online')).toHaveCount(0);
  await context.setOffline(false);
});

for (const pasted of ['12.8707, 74.8475', 'https://www.google.com/maps/place/X/@12.8707,74.8475,17z']) {
  test(`pasting ${pasted} plans a trip to the pinned location`, async ({ page }) => {
    await searchTo(page, pasted);
    await searchDialog(page)
      .getByRole('button', { name: new RegExp(`^${en['search.pinned']}`) })
      .click();
    await expect(page).toHaveURL(/to=place:%4012\.87070%2C74\.84750/);
    await expect(planEnd(page, 'plan.to')).toContainText(en['search.pinned']);
    await expect(cards(page).first()).toBeVisible();
  });
}

test.describe('in Chromium', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Clipboard reads and the WebGL2 map are checked in Chromium');

  test('Paste a location reads the clipboard', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await searchTo(page, NOTHING);
    await page.evaluate(() => navigator.clipboard.writeText('12.8707, 74.8475'));
    await action(page, 'search.paste').click();
    await expect(box(page)).toHaveValue('12.8707, 74.8475');
    await expect(searchDialog(page).getByRole('button', { name: new RegExp(`^${en['search.pinned']}`) })).toBeVisible();
  });

  test('the back gesture leaves Choose on map for the results, keeping the query', async ({ page }) => {
    await searchTo(page, NOTHING);
    await action(page, 'search.onMap').click();
    await expect(searchDialog(page).getByRole('heading', { name: en['search.onMap'] })).toBeVisible();
    await page.goBack();
    await expect(box(page)).toHaveValue(NOTHING);
    await expect(action(page, 'search.onMap')).toBeVisible();
    await page.goBack();
    await expect(searchDialog(page)).toBeHidden();
  });

  test("Choose on map plans a trip to the pin's position, closing search and keeping the From end", async ({ page }, testInfo) => {
    test.slow();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await searchTo(page, NOTHING);
      await openMapPick(page);
      if (testInfo.project.name === 'android-chromium') await evidence(page, testInfo, `search-map-pick-${colorScheme}`);
      const pin = (await searchDialog(page).locator('.map-pick-pin').boundingBox())!;
      const map = (await searchDialog(page).locator('.maplibregl-canvas').boundingBox())!;
      expect(Math.abs(pin.x + pin.width / 2 - (map.x + map.width / 2))).toBeLessThan(2);
      expect(Math.abs(pin.y + pin.height * 0.92 - (map.y + map.height / 2))).toBeLessThan(2);
      await useThisSpot(page);
      await expect(page).toHaveURL(new RegExp(`#/plan\\?to=${SPOT.source}&from=stop:${STATE_BANK}$`));
      const [lat, lon] = /to=place:%40([\d.]+)%2C([\d.]+)/.exec(page.url())!.slice(1).map(Number);
      expect(Math.abs(lon - FRAMED_CITY_CENTRE.lon)).toBeLessThan(0.005);
      expect(Math.abs(lat - FRAMED_CITY_CENTRE.lat)).toBeLessThan(0.02);
      await expect(planEnd(page, 'plan.to')).toContainText(en['search.pinned']);
      await expect(planEnd(page, 'plan.from')).toContainText(stopName(STATE_BANK));
    }
  });

  test('Choose on map from the search bar plans a trip to the pin', async ({ page }) => {
    test.slow();
    await page.goto('./');
    await page.getByRole('button', { name: en['search.hint'] }).click();
    await box(page).fill(NOTHING);
    await openMapPick(page);
    await useThisSpot(page);
    await expect(page).toHaveURL(new RegExp(`#/plan\\?to=${SPOT.source}$`));
    await expect(planEnd(page, 'plan.to')).toContainText(en['search.pinned']);
  });

  test.describe('beside the list', () => {
    test.use({ ...DESKTOP, geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

    test('Plan from here, then Choose on map, plans from the stop to the pin', async ({ page }) => {
      test.slow();
      await page.goto('./');
      const card = page.locator('.pane-list').getByRole('link').filter({ has: page.getByRole('heading', { level: 2 }) }).first();
      const stop = new URLSearchParams((await card.getAttribute('href'))!.split('?')[1]).get('stop')!;
      await card.click();
      await page.locator('.pane-detail').getByRole('button', { name: en['nearby.planFrom'] }).click();
      await box(page).fill(NOTHING);
      await openMapPick(page);
      await useThisSpot(page);
      await expect(page).toHaveURL(new RegExp(`#/plan\\?to=${SPOT.source}&from=stop:${stop}$`));
      await expect(planEnd(page, 'plan.from')).toContainText(stopName(stop));
    });
  });
});
