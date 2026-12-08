import { expect, test } from '@playwright/test';
import { STATE_BANK_BUS_STAND, cards, en, fill, KAIKAMBA, net, pickStop, planEnd, planUrl, searchDialog, STATE_BANK, stopName } from './helpers';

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

test('a place pinned under an id that moved still opens that place, pinned', async ({ page }) => {
  const [oldId, id] = Object.entries(net.moved.place)[0];
  const place = net.places.find((p) => p.id === id)!;
  await page.addInitScript(
    ([oldId, { name, lat, lon }]) => localStorage.setItem('mb:v1:pinned', JSON.stringify([{ name, kind: 'place', id: oldId, lat, lon }])),
    [oldId, place] as const,
  );

  await page.goto('./#/nearby');
  await page.getByRole('link', { name: place.name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/plan\\?to=place:${id}$`));
  await expect(planEnd(page, 'plan.to')).toContainText(place.name);
  await expect(page.getByRole('button', { name: fill('nearby.pin', { name: place.name }) })).toHaveAttribute('aria-pressed', 'true');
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
