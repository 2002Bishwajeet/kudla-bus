import { expect, test } from '@playwright/test';
import { DESKTOP, evidence, plate } from './helpers';

const PAGES = [
  ['route', './route/45c/', '45C: State Bank → Katipalla Kaikamba'],
  ['stop', './stop/kankanady/', 'Kankanady'],
  ['routes', './routes/', 'Bus routes in Mangalore'],
  ['routes-range', './routes/40-49/', 'Bus routes 40–49 in Mangalore'],
] as const;

for (const [size, use] of [['phone', {}], ['desktop', DESKTOP]] as const) {
  test.describe(size, () => {
    test.use(use);

    for (const [what, url, heading] of PAGES) {
      test(`the ${what} search page is plain HTML in the app's colours (#241)`, async ({ page }, testInfo) => {
        await page.goto(url);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
        await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Mangalore Bus' })).toBeVisible();
        await expect(page.getByRole('contentinfo')).toContainText('Data may be wrong: check the board on the bus.');

        if (testInfo.project.name !== 'android-chromium') return;
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme });
          await evidence(page, testInfo, `${what}-page-${size}-${colorScheme}`);
        }
      });
    }
  });
}

test('Open in app on a route page opens the route in the app (#241)', async ({ page }) => {
  await page.goto('./route/45c/');
  await page.getByRole('link', { name: 'Open in app' }).click();
  await expect(page).toHaveURL(/\/#\/route\/45c$/);
  await expect(page.getByRole('heading', { level: 1, name: plate('45C') })).toBeVisible();
});
