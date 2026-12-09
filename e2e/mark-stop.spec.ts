import { expect, test } from '@playwright/test';
import { en, evidence, fill, STATE_BANK, STATE_BANK_BUS_STAND, stopName } from './helpers';

test.describe('Mark this stop', () => {
  test.use({ geolocation: { ...STATE_BANK_BUS_STAND, accuracy: 12 }, permissions: ['geolocation'] });

  test('the stop card asks for the bus and its direction, then the location, only on a tap', async ({ page, context }, testInfo) => {
    await page.goto('./');
    const card = page.getByRole('main').locator('.stop-card').filter({ hasText: stopName(STATE_BANK) });
    const mark = card.getByRole('button', { name: `${en['mark.button']}: ${stopName(STATE_BANK)}`, exact: true });
    await expect(card.getByRole('group', { name: en['mark.bus'] })).toHaveCount(0);

    await mark.click();
    await expect(mark).toHaveAttribute('aria-expanded', 'true');
    // Chromium gives a watchPosition started while Nearby's watch runs no fix until the position changes.
    await context.setGeolocation({ ...STATE_BANK_BUS_STAND, latitude: STATE_BANK_BUS_STAND.latitude + 0.00001, accuracy: 12 });
    await expect(card.getByRole('status')).toHaveText(fill('here.found', { m: 12 }));

    const buses = card.getByRole('group', { name: en['mark.bus'] });
    await expect(buses.getByRole('radio')).toHaveCount(8);
    await buses.locator('.filter-chip').first().click();
    const toward = card.getByRole('group', { name: en['mark.toward'] });
    await expect(toward.getByRole('radio')).not.toHaveCount(0);
    await toward.locator('.filter-chip').first().click();
    await expect(toward.getByRole('radio').first()).toBeChecked();
    await expect(card.getByRole('link', { name: en['here.send'] })).toHaveAttribute('href', /template=stop-location\.yml/);

    if (testInfo.project.name !== 'android-chromium') return;
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await evidence(page, testInfo, `mark-stop-${colorScheme}`);
    }
  });
});
