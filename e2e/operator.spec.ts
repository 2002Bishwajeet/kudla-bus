import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { plan } from '../src/routing/plan';
import type { Operator } from '../src/types';
import { evidence, STATE_BANK_BUS_STAND, cards, en, fill, KAIKAMBA, net, planUrl, prefix, STATE_BANK } from './helpers';

const runBy = (operator: Operator) => net.routes.filter((r) => r.operator === operator).length;

const main = (page: Page) => page.getByRole('main');
const group = (page: Page) => main(page).getByRole('group', { name: en['filter.label'] });
const option = (page: Page, key: string) => group(page).getByRole('radio', { name: en[key] });
const pick = (page: Page, key: string) => group(page).getByText(en[key], { exact: true }).click();
const showAll = (page: Page) => main(page).getByRole('button', { name: en['filter.showAll'] });
const routeRows = (page: Page) => main(page).getByRole('listitem');
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('mb:v1:operator'));

async function shot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name !== 'android-chromium') return;
  await evidence(page, testInfo, name);
}

test('Routes: the filter narrows the list and "Show all buses" brings everything back', async ({ page }, testInfo) => {
  await page.goto('./#/routes');
  await expect(option(page, 'filter.all')).toBeChecked();
  await expect(routeRows(page)).toHaveCount(net.routes.length);

  await pick(page, 'operator.private');
  await expect(option(page, 'operator.private')).toBeChecked();
  await expect(routeRows(page)).toHaveCount(runBy('private'));

  await pick(page, 'operator.ksrtc');
  await expect(option(page, 'operator.ksrtc')).toBeChecked();
  await expect(routeRows(page)).toHaveCount(runBy('ksrtc'));
  if (!runBy('ksrtc')) {
    await expect(main(page)).toContainText(fill('filter.noRoutes', { operator: en['operator.ksrtc'] }));
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await shot(page, testInfo, `routes-ksrtc-empty-${colorScheme}`);
    }
    await showAll(page).click();
    await expect(option(page, 'filter.all')).toBeChecked();
    await expect(routeRows(page)).toHaveCount(net.routes.length);
  }
});

test('one saved choice: set on Routes, shown in Settings, changed there, seen on Routes', async ({ page }, testInfo) => {
  await page.goto('./#/routes');
  await pick(page, 'operator.private');
  expect(await stored(page)).toBe('"private"');

  await page.goto('./#/settings');
  await expect(main(page).getByText(en['filter.label'])).toBeVisible();
  await expect(option(page, 'operator.private')).toBeChecked();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await shot(page, testInfo, `settings-buses-to-show-${colorScheme}`);
  }

  await pick(page, 'filter.all');
  expect(await stored(page)).toBe('"all"');
  await page.goto('./#/routes');
  await expect(option(page, 'filter.all')).toBeChecked();
  await expect(routeRows(page)).toHaveCount(net.routes.length);
});

test('Plan: the planner searches only the chosen buses', async ({ page }, testInfo) => {
  const count = (operator?: Operator) => plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA }, operator).length;
  test.skip(!count(), 'State Bank and Kaikamba are not connected');

  await page.goto(planUrl(STATE_BANK, KAIKAMBA));
  await expect(cards(page)).toHaveCount(count());

  await pick(page, 'operator.private');
  await expect(cards(page)).toHaveCount(count('private'));

  await pick(page, 'operator.ksrtc');
  if (count('ksrtc')) {
    await expect(cards(page)).toHaveCount(count('ksrtc'));
    return;
  }
  const others = count('private');
  const key = others === 0 ? 'filter.noTrip' : others === 1 ? 'filter.otherTrip' : 'filter.otherTrips';
  await expect(main(page)).toContainText(fill(key, { operator: en['operator.ksrtc'], other: en['operator.private'], n: others }));
  await expect(cards(page)).toHaveCount(0);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await shot(page, testInfo, `plan-ksrtc-empty-${colorScheme}`);
  }
  await showAll(page).click();
  await expect(option(page, 'filter.all')).toBeChecked();
  await expect(cards(page)).toHaveCount(count());
});

test.describe('Nearby', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

  test('with no KSRTC data yet, KSRTC shows the empty state instead of plates', async ({ page }, testInfo) => {
    test.skip(runBy('ksrtc') > 0, 'ksrtc.json has routes now');
    await page.goto('./#/routes');
    await pick(page, 'operator.ksrtc');

    await page.goto('./');
    const plates = main(page).getByRole('list', { name: prefix('nearby.routesAt') });
    await expect(main(page)).toContainText(fill('filter.noStops', { operator: en['operator.ksrtc'] }));
    await expect(plates).toHaveCount(0);
    await shot(page, testInfo, 'nearby-ksrtc-empty-light');

    await showAll(page).click();
    await expect(plates).toHaveCount(3);
    expect(await stored(page)).toBe('"all"');
  });
});
