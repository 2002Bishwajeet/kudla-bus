import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  DESKTOP,
  KAIKAMBA,
  STATE_BANK,
  STATE_BANK_BUS_STAND,
  cards,
  coords,
  en,
  net,
  noWebGL,
  planUrl,
  plate,
  prefix,
  searchDialog,
  settle,
  startTrip,
  stillMap,
} from './helpers';

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const route = net.routes.find((r) => r.number === '45C')!;
const ROUTE = `./#/route/${route.id}`;
const main = (page: Page) => page.getByRole('main');

/** Runs axe on the page as it is, in light and dark, and fails on any serious or critical violation. */
async function expectAccessible(page: Page, screen: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await settle(page);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
    const serious = violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
    expect.soft(serious, `${screen}, ${colorScheme}`).toEqual([]);
  }
}

test.skip(({ browserName }) => browserName !== 'chromium', 'Axe runs once, in Chromium, where the WebGL map is checked');

test.describe('phone', () => {
  test.describe('with location', () => {
    test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

    test('Nearby, located', async ({ page }) => {
      await page.goto('./');
      await expect(main(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      await expectAccessible(page, 'Nearby, located');
    });

    test('search open', async ({ page }) => {
      await page.goto('./');
      await page.getByRole('button', { name: en['search.hint'] }).click();
      await searchDialog(page).getByRole('searchbox', { name: en['search.hint'] }).fill('kan');
      await expect(searchDialog(page).getByRole('region', { name: en['search.stops'] })).toBeVisible();
      await expectAccessible(page, 'Search');
    });
  });

  test('Nearby, asking for location', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('region', { name: en['location.nearbyTitle'] })).toBeVisible();
    await expectAccessible(page, 'Nearby, ask');
  });

  test('Plan with results', async ({ page }) => {
    await page.goto(planUrl(STATE_BANK, KAIKAMBA));
    await expect(cards(page).first()).toBeVisible();
    await expectAccessible(page, 'Plan');
  });

  test('Routes list', async ({ page }) => {
    await page.goto('./#/routes');
    await expect(main(page).getByRole('img', { name: plate('45C'), exact: true }).first()).toBeVisible();
    await expectAccessible(page, 'Routes');
  });

  test('route page', async ({ page }) => {
    await page.goto(ROUTE);
    await expect(page.getByRole('heading', { level: 1, name: plate('45C') })).toBeVisible();
    await expectAccessible(page, 'Route');
  });

  test('Settings', async ({ page }) => {
    await page.goto('./#/settings');
    await expect(page.getByRole('heading', { name: en['settings.dataVersion'] })).toBeVisible();
    await expectAccessible(page, 'Settings');
  });

  test.describe('Trip', () => {
    test.use({ geolocation: coords(STATE_BANK), permissions: ['geolocation', 'notifications'] });

    test('map first', async ({ page }) => {
      await startTrip(page);
      await stillMap(main(page));
      await expectAccessible(page, 'Trip, map first');
    });

    test('list fallback without WebGL', async ({ page }) => {
      await noWebGL(page);
      await startTrip(page);
      await expect(page.getByRole('region', { name: en['trip.progress'] })).toBeVisible();
      await expectAccessible(page, 'Trip, list');
    });
  });
});

test.describe('desktop', () => {
  test.use({ ...DESKTOP, geolocation: coords(STATE_BANK), permissions: ['geolocation', 'notifications'] });

  test('Plan with a trip open beside the list', async ({ page }) => {
    await page.goto(planUrl(STATE_BANK, KAIKAMBA));
    await cards(page).first().getByRole('link').first().click();
    await expect(main(page).getByRole('button', { name: en['trip.start'] }).first()).toBeVisible();
    await stillMap(main(page));
    await expectAccessible(page, 'Plan, desktop');
  });

  test('Routes with a route open beside the list', async ({ page }) => {
    await page.goto(ROUTE);
    await expect(page.locator('.pane-detail').getByRole('heading', { level: 2 }).first()).toBeVisible();
    await stillMap(main(page));
    await expectAccessible(page, 'Routes, desktop');
  });

  test('Trip', async ({ page }) => {
    await startTrip(page);
    await stillMap(main(page));
    await expectAccessible(page, 'Trip, desktop');
  });
});
