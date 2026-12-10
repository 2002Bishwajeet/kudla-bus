import { expect, test } from '@playwright/test';
import { awaitFix, en, evidence, fixStrings, openFixSheet, STATE_BANK_BUS_STAND } from './helpers';

test.describe('Mark this stop', () => {
  test.use({ geolocation: { ...STATE_BANK_BUS_STAND, accuracy: 12 }, permissions: ['geolocation'] });

  test("Fix this stop → I'm at the stop now asks for the bus and its direction, then the location, only on a tap", async ({ page, context }, testInfo) => {
    const sheet = await openFixSheet(page);
    await expect(sheet.getByRole('group', { name: en['mark.bus'] })).toHaveCount(0);

    await sheet.getByRole('button', { name: fixStrings['fix.here'], exact: true }).click();
    await awaitFix(sheet, context);

    const buses = sheet.getByRole('group', { name: en['mark.bus'] });
    await expect(buses.getByRole('radio')).toHaveCount(8);
    await buses.locator('.filter-chip').first().click();
    const toward = sheet.getByRole('group', { name: en['mark.toward'] });
    await expect(toward.getByRole('radio')).not.toHaveCount(0);
    await toward.locator('.filter-chip').first().click();
    await expect(toward.getByRole('radio').first()).toBeChecked();
    await expect(sheet.getByRole('button', { name: en['here.send'] })).toBeVisible();

    if (testInfo.project.name !== 'android-chromium') return;
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await evidence(page, testInfo, `mark-stop-${colorScheme}`);
    }
  });
});
