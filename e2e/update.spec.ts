import { expect, test } from '@playwright/test';
import { appVersion } from '../scripts/app-version';
import { DESKTOP, en, evidence, fill, read } from './helpers';

const update = read<{ en: Record<string, string> }>('src/i18n/update.json').en;
const version = appVersion();

for (const [size, use] of [['phone', {}], ['desktop', DESKTOP]] as const) {
  test.describe(size, () => {
    test.use(use);

    test('Settings → About checks for updates and says the app is current (#243)', async ({ page }, testInfo) => {
      await page.goto('./#/settings');
      const main = page.getByRole('main');
      await expect(main.getByText(fill('settings.appVersion', { version }))).toBeVisible();
      await main.getByRole('button', { name: en['update.check'], exact: true }).click();
      await expect(main.getByText(update['update.current'], { exact: true })).toBeVisible();

      if (testInfo.project.name !== 'android-chromium') return;
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await evidence(page, testInfo, `update-check-${size}-${colorScheme}`);
      }
    });
  });
}

test('after a silent update, says once which version it updated to (#243)', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('mb:v1:appVersion', JSON.stringify('0.0.0'));
    }
  });
  await page.goto('./');
  const note = page.getByRole('status').getByText(fill('pwa.updatedTo', { version }), { exact: true });
  await expect(note).toBeVisible();
  await page.reload();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(note).toHaveCount(0);
});
