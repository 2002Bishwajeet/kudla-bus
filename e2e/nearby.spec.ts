import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

const en: Record<string, string> = JSON.parse(readFileSync(join(process.cwd(), 'src/i18n/en.json'), 'utf8'));
const prefix = (key: string) => new RegExp('^' + en[key].split('{')[0]);

// The service bus stand at State Bank, Hampankatta.
const BUS_STAND = { latitude: 12.86317, longitude: 74.83735 };
// Bengaluru: far from every Mangalore stop.
const FAR_AWAY = { latitude: 12.9716, longitude: 77.5946 };

/** Evidence screenshots, once per run (Pixel 5). */
async function shot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name !== 'android-chromium') return;
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
}

const stopCards = (page: Page) => page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') });

test.describe('near the service bus stand', () => {
  test.use({ geolocation: BUS_STAND, permissions: ['geolocation'] });

  test('shows the 3 nearest stops with route chips', async ({ page }, testInfo) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('./');
      await expect(stopCards(page)).toHaveCount(3);
      for (const chips of await stopCards(page).all()) {
        await expect(chips.getByRole('link').first()).toHaveAttribute('href', /^#\/route\/.+/);
      }
      await expect(page.getByText(en['locating'])).toHaveCount(0);
      const maps = page.getByRole('main').getByRole('link', { name: new RegExp(`^${en['maps.open']}: `) });
      await expect(maps).toHaveCount(3);
      await expect(maps.first()).toHaveAttribute(
        'href',
        /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=-?\d+\.\d{6},-?\d+\.\d{6}$/,
      );
      await expect(maps.first()).toHaveAttribute('target', '_blank');
      await shot(page, testInfo, `nearby-${colorScheme}`);
    }

    expect(await page.evaluate(() => localStorage.getItem('mb:v1:lastfix'))).toContain('12.86');

    await page.getByRole('main').getByRole('link').filter({ has: page.getByRole('heading', { level: 2 }) }).first().click();
    await expect(page).toHaveURL(/#\/plan\?to=stop:.+$/);
  });

  test('pins a stop from its card', async ({ page }) => {
    await page.goto('./');
    const pin = page.getByRole('button', { name: prefix('nearby.pin') }).first();
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('list', { name: en['nearby.shortcuts'] }).getByRole('link')).toHaveCount(1);
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
  });

  test('live search from the first letter, grouped, and back closes it', async ({ page }, testInfo) => {
    await page.goto('./');
    await page.getByRole('button', { name: en['search.hint'] }).click();
    const dialog = page.getByRole('dialog', { name: en['search.hint'] });
    const input = dialog.getByRole('searchbox', { name: en['search.hint'] });
    await expect(input).toBeFocused();

    await input.fill('k');
    await expect(dialog.getByRole('region', { name: en['search.stops'] }).getByRole('button').first()).toBeVisible();

    await input.fill('kankanadi');
    const stops = dialog.getByRole('region', { name: en['search.stops'] });
    await expect(stops.getByRole('button').first()).toBeVisible();
    await shot(page, testInfo, 'search-results-light');

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).not.toHaveURL(/#\/plan/);

    await page.getByRole('button', { name: en['search.hint'] }).click();
    await input.fill('kankanadi');
    await stops.getByRole('button').first().click();
    await expect(page).toHaveURL(/#\/plan\?to=stop:.+$/);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:recents') || '[]'));
    expect(saved).toHaveLength(1);
    expect(saved[0].kind).toBe('stop');

    // The picked stop comes back under Recent, and as a chip on Nearby.
    await page.goBack();
    await expect(page.getByRole('list', { name: en['nearby.shortcuts'] }).getByRole('link')).toHaveCount(1);
    await page.getByRole('button', { name: en['search.hint'] }).click();
    await expect(dialog.getByRole('region', { name: en['search.recent'] }).getByRole('button')).toHaveCount(1);
  });

  test('a route result opens the route', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: en['search.hint'] }).click();
    await page.getByRole('searchbox', { name: en['search.hint'] }).fill('37');
    await page.getByRole('region', { name: en['search.routes'] }).getByRole('button').first().click();
    await expect(page).toHaveURL(/#\/route\/37$/);
  });
});

test.describe('location denied', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const deny = (_ok: unknown, err?: (e: { code: number; message: string }) => void) => {
        setTimeout(() => err?.({ code: 1, message: 'User denied Geolocation' }));
        return 1;
      };
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { watchPosition: deny, getCurrentPosition: deny, clearWatch() {} },
      });
    });
  });

  test('shows one line and a search action', async ({ page }, testInfo) => {
    await page.goto('./');
    await expect(page.getByText(en['state.locationOff'])).toBeVisible();
    await shot(page, testInfo, 'nearby-denied-light');
    await page.getByRole('button', { name: en['nearby.search'] }).click();
    await expect(page.getByRole('searchbox', { name: en['search.hint'] })).toBeFocused();
  });
});

test.describe('far from every stop', () => {
  test.use({ geolocation: FAR_AWAY, permissions: ['geolocation'] });

  test('names the nearest stop and its distance', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByText(prefix('state.noStopNearby'))).toContainText(/km/);
    await expect(page.getByRole('button', { name: en['nearby.search'] })).toBeVisible();
  });
});
