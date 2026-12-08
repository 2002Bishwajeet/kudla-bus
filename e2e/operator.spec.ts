import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { plan } from '../src/routing/plan';
import type { Network, Operator } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');
const fill = (key: string, vars: Record<string, string | number>) =>
  en[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
const runBy = (operator: Operator) => net.routes.filter((r) => r.operator === operator).length;

const BUS_STAND = { latitude: 12.86317, longitude: 74.83735 };
const STATE_BANK = 'state-bank';
const KAIKAMBA = 'katipalla-kaikamba';

const main = (page: Page) => page.getByRole('main');
const group = (page: Page) => main(page).getByRole('group', { name: en['filter.label'] });
const option = (page: Page, key: string) => group(page).getByRole('radio', { name: en[key] });
const pick = (page: Page, key: string) => group(page).getByText(en[key], { exact: true }).click();
const showAll = (page: Page) => main(page).getByRole('button', { name: en['filter.showAll'] });
const routeRows = (page: Page) => main(page).getByRole('listitem');
const tripCards = (page: Page) => main(page).getByRole('article');
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('mb:v1:operator'));

async function shot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name !== 'android-chromium') return;
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true, animations: 'disabled' });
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

  await page.goto(`./#/plan?to=stop:${KAIKAMBA}&from=stop:${STATE_BANK}`);
  await expect(tripCards(page)).toHaveCount(count());

  await pick(page, 'operator.private');
  await expect(tripCards(page)).toHaveCount(count('private'));

  await pick(page, 'operator.ksrtc');
  if (count('ksrtc')) {
    await expect(tripCards(page)).toHaveCount(count('ksrtc'));
    return;
  }
  await expect(main(page)).toContainText(fill('filter.noTrip', { operator: en['operator.ksrtc'] }));
  await expect(tripCards(page)).toHaveCount(0);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await shot(page, testInfo, `plan-ksrtc-empty-${colorScheme}`);
  }
  await showAll(page).click();
  await expect(option(page, 'filter.all')).toBeChecked();
  await expect(tripCards(page)).toHaveCount(count());
});

test.describe('Nearby', () => {
  test.use({ geolocation: BUS_STAND, permissions: ['geolocation'] });

  test('with no KSRTC data yet, KSRTC shows the empty state instead of plates', async ({ page }, testInfo) => {
    test.skip(runBy('ksrtc') > 0, 'ksrtc.json has routes now');
    await page.goto('./#/routes');
    await pick(page, 'operator.ksrtc');

    await page.goto('./');
    const plates = main(page).getByRole('list', { name: new RegExp('^' + en['nearby.routesAt'].split('{')[0]) });
    await expect(main(page)).toContainText(fill('filter.noStops', { operator: en['operator.ksrtc'] }));
    await expect(plates).toHaveCount(0);
    await shot(page, testInfo, 'nearby-ksrtc-empty-light');

    await showAll(page).click();
    await expect(plates).toHaveCount(3);
    expect(await stored(page)).toBe('"all"');
  });
});
