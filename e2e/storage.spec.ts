import { expect, test } from '@playwright/test';
import { STATE_BANK_BUS_STAND, cards, en, KAIKAMBA, pickStop, planUrl, searchDialog, STATE_BANK, stopName } from './helpers';

test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

test('the app works with storage blocked', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  });

  await page.goto('./#/plan');
  await pickStop(page, 'plan.to', KAIKAMBA);
  await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}$`));
  await expect(cards(page).first()).toBeVisible();

  await page.getByRole('banner').getByRole('link', { name: en['nav.settings'] }).click();
  await page.getByRole('radio', { name: en['settings.themeDark'] }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('navigation').getByRole('link', { name: en['nav.nearby'] }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('recents survive a reload', async ({ page }) => {
  await page.goto(planUrl(STATE_BANK, KAIKAMBA));
  await expect(cards(page).first()).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: en['nav.nearby'] }).click();
  await expect(page).toHaveURL(/#\/nearby$/);
  await page.reload();
  await page.getByRole('button', { name: en['search.hint'] }).click();
  const recent = searchDialog(page).getByRole('region', { name: en['search.recent'] });
  await expect(recent.getByRole('button').first()).toContainText(stopName(KAIKAMBA));
});
