import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { cards, detailPane, DESKTOP, en, evidence, KAIKAMBA, net, plate, planUrl, prefix, STATE_BANK, STATE_BANK_BUS_STAND, startTrip, stillMap } from './helpers';

const route = net.routes.find((r) => r.number === '45C')!;
const stopCards = (page: Page) => page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') });

test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation', 'notifications'] });

const pixel5Only = (testInfo: TestInfo) => test.skip(testInfo.project.name !== 'android-chromium', 'The README shows the Pixel 5 project');

test.describe('phone', () => {
  test('README screenshots: Nearby, Plan, Route 45C and Trip on the map (#234)', async ({ page }, testInfo) => {
    pixel5Only(testInfo);
    await page.emulateMedia({ colorScheme: 'light' });
    test.slow();
    await page.goto('./');
    await expect(stopCards(page)).toHaveCount(3);
    await expect(page.getByText(en['locating'])).toHaveCount(0);
    await evidence(page, testInfo, 'readme-nearby');

    await page.goto(planUrl(STATE_BANK, KAIKAMBA));
    await expect(cards(page).first().getByRole('link', { name: plate('45C'), exact: true })).toBeVisible();
    await evidence(page, testInfo, 'readme-plan');

    await page.goto(`./#/route/${route.id}`);
    await expect(page.getByRole('heading', { level: 1, name: plate('45C') })).toBeVisible();
    await evidence(page, testInfo, 'readme-route');

    await startTrip(page);
    await expect(page.getByRole('main').locator('canvas')).toBeVisible();
    await stillMap(page.getByRole('main'));
    await evidence(page, testInfo, 'readme-trip');
  });
});

test.describe('desktop', () => {
  test.use(DESKTOP);

  test('README screenshot: Nearby beside the map at 1440×900 (#234)', async ({ page }, testInfo) => {
    pixel5Only(testInfo);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('./');
    await expect(stopCards(page)).toHaveCount(3);
    await expect(detailPane(page).locator('canvas')).toBeVisible();
    await stillMap(detailPane(page));
    await evidence(page, testInfo, 'readme-desktop');
  });
});
