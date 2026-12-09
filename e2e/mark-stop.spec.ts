import { expect, test } from '@playwright/test';
import { en, evidence, fill, fixSheet, fixStrings, STATE_BANK, STATE_BANK_BUS_STAND, stopName } from './helpers';

test.describe('Mark this stop', () => {
  test.use({ geolocation: { ...STATE_BANK_BUS_STAND, accuracy: 12 }, permissions: ['geolocation'] });

  test("Fix this stop → I'm at the stop now asks for the bus and its direction, then the location, only on a tap", async ({ page, context }, testInfo) => {
    await page.goto('./');
    const card = page.getByRole('main').locator('.stop-card').filter({ hasText: stopName(STATE_BANK) });
    await card.getByRole('button', { name: en['fix.button'], exact: true }).click();
    const sheet = fixSheet(page, STATE_BANK);
    await expect(sheet.getByRole('group', { name: en['mark.bus'] })).toHaveCount(0);

    await sheet.getByRole('button', { name: fixStrings['fix.here'], exact: true }).click();
    // A watchPosition started while Nearby's watch runs gets no fix until the position changes, and the sheet's
    // watch can start after a single nudge (seen in WebKit), so nudge until it reports.
    let nudge = 0;
    await expect(async () => {
      nudge++;
      await context.setGeolocation({ ...STATE_BANK_BUS_STAND, latitude: STATE_BANK_BUS_STAND.latitude + 0.00001 * (nudge % 2 ? 1 : 2), accuracy: 12 });
      await expect(sheet.getByRole('status')).toHaveText(fill('here.found', { m: 12 }), { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });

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
