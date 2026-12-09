import { expect, test } from '@playwright/test';
import { DESKTOP, en, evidence, fixSheet, fixStrings, read, STATE_BANK, STATE_BANK_BUS_STAND, stopName } from './helpers';

const legal = read<Record<string, string>>('src/i18n/legal/en.json');

for (const [size, use] of [['phone', {}], ['desktop', DESKTOP]] as const) {
  test.describe(size, () => {
    test.use(use);

    test('Settings → About opens the privacy policy and terms of use (#225)', async ({ page }, testInfo) => {
      await page.goto('./#/settings');
      await page.getByRole('main').getByRole('link', { name: en['legal.title'], exact: true }).click();
      await expect(page).toHaveURL(/#\/privacy$/);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 2, name: legal['privacy.title'] })).toBeVisible();
      await expect(main.getByRole('heading', { level: 2, name: legal['terms.title'] })).toBeAttached();
      await expect(main.getByText(legal['privacy.photon'])).toBeAttached();

      if (testInfo.project.name !== 'android-chromium') return;
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await evidence(page, testInfo, `privacy-${size}-${colorScheme}`);
      }
    });
  });
}

test.describe('first stop mark', () => {
  test.use({ geolocation: { ...STATE_BANK_BUS_STAND, accuracy: 12 }, permissions: ['geolocation'] });

  test('the privacy note links to the privacy policy (#225)', async ({ page }) => {
    await page.goto('./');
    const card = page.getByRole('main').locator('.stop-card').filter({ hasText: stopName(STATE_BANK) });
    await card.getByRole('button', { name: en['fix.button'], exact: true }).click();
    const sheet = fixSheet(page, STATE_BANK);
    await sheet.getByRole('button', { name: fixStrings['fix.here'], exact: true }).click();
    await expect(sheet.getByText(en['mark.privacy'])).toBeVisible();
    await sheet.getByRole('link', { name: en['legal.read'], exact: true }).click();
    await expect(page).toHaveURL(/#\/privacy$/);
    await expect(page.getByRole('main').getByRole('heading', { level: 2, name: legal['privacy.title'] })).toBeVisible();
  });
});
