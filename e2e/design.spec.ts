import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const en: Record<string, string> = JSON.parse(readFileSync(join(process.cwd(), 'src/i18n/en.json'), 'utf8'));
const stopCards = new RegExp('^' + en['nearby.routesAt'].split('{')[0]);

// The service bus stand at State Bank, Hampankatta.
test.use({ geolocation: { latitude: 12.86317, longitude: 74.83735 }, permissions: ['geolocation'] });

test('every phone screen in light and dark, for docs/design (docs/DESIGN.md)', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken at Pixel 5 only');
  test.slow();
  const main = page.getByRole('main');
  const sheet = page.getByRole('dialog');

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const shot = (screen: string) =>
      page.screenshot({ path: testInfo.outputPath(`${screen}-${colorScheme}.png`), fullPage: true, animations: 'disabled' });

    await page.goto('./');
    await expect(main.getByRole('list', { name: stopCards })).toHaveCount(3);
    await shot('nearby');

    await page.getByRole('button', { name: en['search.hint'] }).click();
    await sheet.getByRole('searchbox', { name: en['search.hint'] }).fill('kank');
    await expect(sheet.getByRole('region', { name: en['search.stops'] }).getByRole('button').first()).toBeVisible();
    await shot('search');

    await page.goto('./#/plan');
    await expect(main.getByText(en['plan.pickTo'])).toBeVisible();
    await shot('plan');

    await page.goto('./#/plan?to=stop:katipalla-kaikamba&from=stop:state-bank');
    const option = main.getByRole('article').first();
    await expect(option).toBeVisible();
    await shot('plan-options');

    await option.getByRole('button', { name: en['trip.start'] }).click();
    await expect(page).toHaveURL(/#\/trip$/);
    const end = main.getByRole('button', { name: en['trip.end'] });
    await expect(end).toBeVisible();
    await shot('trip');
    await end.click();

    await page.goto('./#/routes');
    await expect(main.getByRole('link').first()).toBeVisible();
    await shot('routes');

    await page.goto('./#/route/37a');
    await expect(page.getByRole('heading', { level: 1, name: 'Bus 37A' })).toBeVisible();
    await shot('route');

    await main.getByRole('button', { name: en['map.show'] }).click();
    await expect(sheet.locator('canvas')).toBeVisible();
    await expect(sheet.getByRole('status')).toHaveCount(0, { timeout: 20_000 });
    await sheet.getByRole('button', { name: en['sheet.handle'] }).click();
    await page.screenshot({ path: testInfo.outputPath(`route-map-${colorScheme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');

    await page.goto('./#/settings');
    await expect(page.getByRole('heading', { level: 1, name: en['nav.settings'] })).toBeVisible();
    await shot('settings');
  }
});
