import { expect, test, type Page } from '@playwright/test';
import { anyPlate, en, evidence, net, plate } from './helpers';

const main = (page: Page) => page.getByRole('main');
const search = (page: Page) => page.getByRole('searchbox', { name: en['routes.search'] });
const routeLinks = (page: Page, number: string) =>
  main(page).getByRole('link').filter({ has: page.getByRole('img', { name: anyPlate(number) }) });
const withNumber = (number: string) => net.routes.filter((r) => r.number === number);
const phone = (name: string) => name === 'android-chromium';

test('43, 43A, 43B, 45B and 45C are separate rows in the Routes list (#284)', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./#/routes');
  for (const [q, numbers] of [
    ['43', ['43', '43A', '43B']],
    ['45', ['45B', '45C']],
  ] as const) {
    await search(page).fill(q);
    for (const number of numbers) {
      expect(withNumber(number).length, number).toBeGreaterThan(0);
      await expect(routeLinks(page, number)).toHaveCount(withNumber(number).length);
    }
    if (phone(testInfo.project.name)) await evidence(page, testInfo, `routes-list-${q}-light`);
  }
});

test('the 43A route screen shows 43A under its own number, marked as unconfirmed (#284, #305)', async ({ page }, testInfo) => {
  const [route] = withNumber('43A');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`./#/route/${route.id}`);
  await expect(page.getByRole('heading', { level: 1, name: plate('43A') })).toBeVisible();
  await expect(main(page).getByText(en['route.unconfirmed'], { exact: true })).toBeVisible();
  if (phone(testInfo.project.name)) await evidence(page, testInfo, 'route-43a-light');
});
