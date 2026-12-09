import { expect, test, type Page } from '@playwright/test';
import { cards, en, evidence, planEnd, searchDialog, STATE_BANK, stillMap } from './helpers';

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

const box = (page: Page) => searchDialog(page).getByRole('searchbox', { name: en['search.hint'] });
const action = (page: Page, key: string) => searchDialog(page).getByRole('button', { name: new RegExp(`^${en[key]}`) });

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

  test("Choose on map plans a trip to the pin's position", async ({ page }, testInfo) => {
    test.slow();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await searchTo(page, NOTHING);
      await action(page, 'search.onMap').click();
      await expect(searchDialog(page).getByRole('heading', { name: en['search.onMap'] })).toBeVisible();
      await stillMap(searchDialog(page));
      if (testInfo.project.name === 'android-chromium') await evidence(page, testInfo, `search-map-pick-${colorScheme}`);
      await searchDialog(page).getByRole('button', { name: en['search.useSpot'] }).click();
      await expect(page).toHaveURL(/to=place:%4012\.\d{5}%2C74\.\d{5}/);
      await expect(planEnd(page, 'plan.to')).toContainText(en['search.pinned']);
    }
  });
});
