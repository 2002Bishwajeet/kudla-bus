import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { plan } from '../src/routing/plan';
import { anyPlate, cards, en, evidenceBoth, fill, net, planUrl, plateUnconfirmed, prefix, shootBoth, STATE_BANK, STATE_BANK_BUS_STAND, stopName } from './helpers';

const main = (page: Page) => page.getByRole('main');
const phone = (testInfo: TestInfo) => testInfo.project.name === 'android-chromium';
const old = net.routes.filter((r) => r.numberConfidence === 'old');
const confirmedNumbers = new Set(net.routes.filter((r) => r.numberConfidence !== 'old').map((r) => r.number));

test.use({ serviceWorkers: 'block' });
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('mb:v1:iosBanner', 'true')));

test('the Routes list ends with the unconfirmed routes in their own section, still searchable (#305)', async ({ page }, testInfo) => {
  const digits = (number: string) => number.replace(/\D+$/, '');
  const route = old.find((r) => digits(r.number) && !confirmedNumbers.has(r.number) && [...confirmedNumbers].some((n) => n.startsWith(digits(r.number))));
  test.skip(!route, 'No unconfirmed route shares a number prefix with a confirmed one');
  const query = digits(route!.number);
  await page.goto('./#/routes');
  await page.getByRole('searchbox', { name: en['routes.search'] }).fill(query);
  const section = main(page).getByRole('region', { name: en['routes.unconfirmed'] });
  await expect(section.getByText(en['routes.unconfirmedNote'])).toBeVisible();
  await expect(section.getByRole('img', { name: plateUnconfirmed(route!.number), exact: true }).first()).toBeVisible();
  const lists = main(page).getByRole('list');
  await expect(lists.last(), 'the unconfirmed section comes last').toHaveAccessibleName(en['routes.unconfirmed']);
  await expect(lists.first().locator('.plate-unconfirmed')).toHaveCount(0);
  if (phone(testInfo)) await evidenceBoth(page, testInfo, 'routes-unconfirmed-section');
});

test('an unconfirmed route opens with a banner holding Wrong bus? and Doesn’t run anymore (#305)', async ({ page }, testInfo) => {
  const [route] = old;
  test.skip(!route, 'No route comes only from old lists');
  await page.goto(`./#/route/${route.id}`);
  const banner = main(page).locator('.banner');
  await expect(banner.getByText(en['route.unconfirmed'], { exact: true })).toBeVisible();
  await expect(banner.getByRole('button', { name: en['report.wrongBus'] })).toBeVisible();
  await expect(banner.getByRole('button', { name: en['report.gone'] })).toBeVisible();
  await expect(main(page).getByRole('button', { name: en['report.wrongBus'] })).toHaveCount(1);
  if (phone(testInfo)) await evidenceBoth(page, testInfo, 'route-unconfirmed-banner');
});

test.describe('at State Bank', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

  test('the stop card puts unconfirmed plates last, as outline plates, and counts only confirmed buses (#305)', async ({ page }, testInfo) => {
    const here = net.routes.filter((r) => r.stopIds.includes(STATE_BANK));
    const confirmed = here.filter((r) => r.numberConfidence !== 'old').length;
    test.skip(confirmed === here.length, 'Every bus at State Bank is confirmed');
    await page.goto('./');
    const card = main(page).locator('.stop-card').filter({ hasText: stopName(STATE_BANK) }).first();
    if (here.length > 8) {
      const toggle = card.locator('button.all-routes');
      await expect(toggle).toHaveText(confirmed > 8 ? fill('nearby.allRoutes', { n: confirmed }) : fill('nearby.moreUnconfirmed', { n: here.length - 8 }));
      await toggle.click();
    }
    const plates = card.getByRole('list', { name: prefix('nearby.routesAt') }).getByRole('img');
    await expect(plates).toHaveCount(here.length);
    const quiet = await plates.evaluateAll((els) => els.map((el) => el.classList.contains('plate-unconfirmed')));
    expect(quiet).toEqual([...Array(confirmed).fill(false), ...Array(here.length - confirmed).fill(true)]);
    if (!phone(testInfo)) return;
    const firstQuiet = card.locator('.plate-unconfirmed').first();
    await shootBoth(page, testInfo, 'nearby-unconfirmed-plates', () => firstQuiet.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' })));
  });
});

test('Plan takes a confirmed bus where an unconfirmed one would also go (#305)', async ({ page }, testInfo) => {
  const avoided = () => {
    for (const route of old.filter((r) => !confirmedNumbers.has(r.number))) {
      const [from, to] = [route.stopIds[0], route.stopIds[route.stopIds.length - 1]];
      const options = plan(net, { stopId: from }, { stopId: to });
      if (options.some((o) => o.legs.some((l) => l.kind === 'ride')) && !options.some((o) => o.unconfirmed)) return { route, from, to, options };
    }
    return undefined;
  };
  const found = avoided();
  test.skip(!found, 'No unconfirmed route has a confirmed alternative');
  const { route, from, to, options } = found!;
  await page.goto(planUrl(from, to));
  await expect(cards(page)).toHaveCount(options.length);
  await expect(main(page).getByRole('img', { name: anyPlate(route.number) })).toHaveCount(0);
  await expect(main(page).getByText(en['plan.unconfirmed'])).toHaveCount(0);
  if (phone(testInfo)) await evidenceBoth(page, testInfo, 'plan-avoids-unconfirmed');
});
