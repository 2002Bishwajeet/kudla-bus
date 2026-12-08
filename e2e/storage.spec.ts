// Recents and blocked storage (docs/SPEC.md → Testing, "Recents and pinned places").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Network } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');
const stopName = (id: string) => net.stops.find((s) => s.id === id)!.name.en;

const BUS_STAND = { latitude: 12.86317, longitude: 74.83735 };
const STATE_BANK = 'state-bank';
const KAIKAMBA = 'katipalla-kaikamba';

const firstCard = (page: Page) => page.getByRole('main').getByRole('article').first();
const searchTo = async (page: Page) => {
  await page.getByRole('button', { name: new RegExp(`^${en['plan.to']}`) }).click();
  return page.getByRole('dialog', { name: en['search.hint'] });
};

test.use({ geolocation: BUS_STAND, permissions: ['geolocation'] });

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
  const dialog = await searchTo(page);
  await dialog.getByRole('searchbox', { name: en['search.hint'] }).fill(stopName(KAIKAMBA));
  const stops = dialog.getByRole('region', { name: en['search.stops'] });
  await stops.getByRole('button').filter({ hasText: stopName(KAIKAMBA) }).first().click();
  await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}$`));
  await expect(firstCard(page)).toBeVisible();

  await page.getByRole('banner').getByRole('link', { name: en['nav.settings'] }).click();
  await page.getByRole('radio', { name: en['settings.themeDark'] }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('navigation').getByRole('link', { name: en['nav.nearby'] }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('recents survive a reload', async ({ page }) => {
  await page.goto(`./#/plan?to=stop:${KAIKAMBA}&from=stop:${STATE_BANK}`);
  await expect(firstCard(page)).toBeVisible();

  await page.reload();
  const dialog = await searchTo(page);
  const recent = dialog.getByRole('region', { name: en['search.recent'] });
  await expect(recent.getByRole('button').first()).toContainText(stopName(KAIKAMBA));
});
