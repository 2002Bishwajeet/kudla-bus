import { expect, test, type Page } from '@playwright/test';
import type { Route } from '../src/types';
import { en, evidenceBoth, net, plateUnconfirmed, shootBoth, STATE_BANK, STATE_BANK_BUS_STAND, stopName } from './helpers';

const BLOG = 'https://mangaloreindia.blogspot.com/p/local-bus-transport.html';
const viaStateBank = net.routes.find((r) => r.stopIds.includes(STATE_BANK))!;
const atStateBank: Route = { ...viaStateBank, id: 'blog-only', number: '999', numberConfidence: 'old', source: 'blog' };
const main = (page: Page) => page.getByRole('main');

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await page.route('**/data/network.json', (r) => r.fulfill({ json: { ...net, routes: [...net.routes, atStateBank] } }));
});

test('a route only the Mangalore India blog lists says it is from an older community list (#283)', async ({ page }, testInfo) => {
  await page.goto(`./#/route/${atStateBank.id}`);
  await expect(main(page).getByText(en['route.fromBlog'], { exact: true })).toBeVisible();
  await expect(main(page).getByText(en['route.unconfirmed'], { exact: true })).toBeVisible();
  if (testInfo.project.name !== 'android-chromium') return;
  await evidenceBoth(page, testInfo, 'route-from-blog');
});

test('About credits the Mangalore India blog and links to its page (#283)', async ({ page }, testInfo) => {
  await page.goto('./#/settings');
  const link = main(page).getByRole('link', { name: en['attr.blogSite'], exact: true });
  await expect(link).toHaveAttribute('href', BLOG);
  await expect(main(page).getByText(en['attr.routes'])).toBeAttached();
  if (testInfo.project.name !== 'android-chromium') return;
  await shootBoth(page, testInfo, 'about-credits-blog', () => link.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' })));
});

test.describe('at State Bank', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

  test('Nearby lists the buses only the blog adds among the buses at State Bank (#283)', async ({ page }, testInfo) => {
      await page.goto('./');
    const card = main(page).locator('.stop-card').filter({ hasText: stopName(STATE_BANK) }).first();
    await card.locator('button.all-routes').click();
    const blogPlate = card.getByRole('img', { name: plateUnconfirmed(atStateBank.number), exact: true }).first();
    await expect(blogPlate).toBeVisible();
    if (testInfo.project.name !== 'android-chromium') return;
    await evidenceBoth(page, testInfo, 'nearby-state-bank-blog-routes', () => blogPlate.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' })));
  });
});
