import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { cards, DESKTOP, en, evidence, planUrl, stillMap, stop, stopName } from './helpers';

// Kankanady has no OSM bus stop: it sits at the place centroid, approximate (#222).
const BOARD = 'kankanady';
const OFF = 'pumpwell';
const markButton = (page: Page) => page.getByRole('main').getByRole('button', { name: `${en['approx.mark']}: ${stopName(BOARD)}`, exact: true }).first();

test.use({ permissions: ['geolocation'], geolocation: { latitude: stop(BOARD).lat + 0.003, longitude: stop(BOARD).lon, accuracy: 12 } });

test.beforeAll(() => {
  expect(stop(BOARD).approx).toBe(true);
});

async function openPlan(page: Page) {
  await page.goto(planUrl(BOARD, OFF));
  await expect(cards(page).first()).toBeVisible();
  if (await page.locator('.pane-list').count()) await cards(page).first().getByRole('link').first().click();
}

async function shoot(page: Page, testInfo: TestInfo, name: string, map: boolean) {
  if (testInfo.project.name !== 'android-chromium') return;
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    if (map) await stillMap(page.getByRole('main'));
    await evidence(page, testInfo, `${name}-${colorScheme}`);
  }
}

for (const [size, use] of [['phone', {}], ['desktop', DESKTOP]] as const) {
  test.describe(size, () => {
    test.use(use);

    test('the plan says the board stop is approximate and offers Mark the real stop', async ({ page }, testInfo) => {
      await openPlan(page);
      await expect(page.getByRole('main').getByText(en['approx.note']).first()).toBeVisible();
      await expect(markButton(page)).toHaveAttribute('aria-expanded', 'false');
      await shoot(page, testInfo, `approx-plan-${size}`, false);
    });

    test('the trip says the board stop is approximate; a tap opens the mark, prefilled with the bus', async ({ page }, testInfo) => {
      await openPlan(page);
      await page.getByRole('main').getByRole('button', { name: en['trip.start'] }).first().click();
      await expect(page).toHaveURL(/#\/trip$/);
      await expect(page.getByRole('main').getByText(en['approx.note']).first()).toBeVisible();
      await shoot(page, testInfo, `approx-trip-${size}`, true);

      await markButton(page).click();
      await expect(markButton(page)).toHaveAttribute('aria-expanded', 'true');
      const buses = page.getByRole('main').getByRole('group', { name: en['mark.bus'] });
      await expect(buses.getByRole('radio', { checked: true })).toHaveCount(1);
      await expect(page.getByRole('main').getByRole('group', { name: en['mark.toward'] }).getByRole('radio', { checked: true })).toHaveCount(1);
      await shoot(page, testInfo, `approx-trip-mark-${size}`, true);
    });
  });
}
