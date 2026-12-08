import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Network } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');
const fill = (key: string, vars: Record<string, string | number>) =>
  en[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
const plate = (number: string) => fill('route.plate', { number });

const route = net.routes.find((r) => r.number === '37A')!;
const stopName = (id: string) => net.stops.find((s) => s.id === id)!.name.en;
const fare = net.fares.find((f) => f.operator === route.operator)!;

const main = (page: Page) => page.getByRole('main');
const rows = (page: Page) => main(page).getByRole('listitem');
const search = (page: Page) => page.getByRole('searchbox', { name: en['routes.search'] });
const routeLink = (page: Page, number: string) =>
  main(page).getByRole('link').filter({ has: page.getByRole('img', { name: plate(number), exact: true }) });

test('the list shows every route and the search narrows it by number', async ({ page }) => {
  await page.goto('./#/routes');
  await expect(rows(page)).toHaveCount(net.routes.length);

  await search(page).fill('37');
  const expected = net.routes.filter((r) => r.number.toLowerCase().startsWith('37'));
  await expect(rows(page)).toHaveCount(expected.length);
  const numbers = await main(page).locator('.plate').allTextContents();
  expect(numbers.every((n) => n.startsWith('37')), numbers.join(' ')).toBe(true);

  await search(page).fill('zzzz');
  await expect(rows(page)).toHaveCount(0);
  await expect(main(page)).toContainText(fill('routes.none', { q: 'zzzz' }));
  // The empty state's button; the search bar's icon button has the same name but no text.
  await main(page).getByRole('button').filter({ hasText: en['routes.clear'] }).click();
  await expect(rows(page)).toHaveCount(net.routes.length);
  await expect(search(page)).toBeFocused();
});

test('a place name finds the routes that call there', async ({ page }) => {
  await page.goto('./#/routes');
  await search(page).fill('katipalla');
  await expect(routeLink(page, '37A')).toBeVisible();
});

test('route detail shows stops, frequency, fare and a prefilled report link', async ({ page }) => {
  await page.goto('./#/routes');
  await search(page).fill('37');
  await routeLink(page, '37A').click();

  await expect(page).toHaveURL(new RegExp(`#/route/${route.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: plate('37A') })).toBeVisible();
  await expect(main(page).getByRole('heading', { level: 2 }).first()).toHaveText(
    `${stopName(route.from)} → ${stopName(route.to)}`,
  );
  await expect(main(page)).toContainText(en['operator.private']);
  await expect(main(page)).toContainText(fill('route.formerly', { number: route.oldNumber! }));
  await expect(main(page)).toContainText(fill('everyMin', { min: route.headwayMin! }));
  await expect(main(page)).toContainText(fill('fareFrom', { inr: fare.minimumInr }));
  await expect(main(page)).toContainText(
    fill('studentOff', { pct: fare.studentDiscountPct!, note: fare.studentNote }).trim(),
  );

  const stopList = main(page).getByRole('list', { name: en['route.stops'] });
  const stops = stopList.locator('a.list-item');
  await expect(stops).toHaveCount(route.stopIds.length);
  await expect(stops.first()).toHaveAccessibleName(fill('route.planTo', { stop: stopName(route.stopIds[0]) }));
  await expect(stops.last()).toHaveText(stopName(route.stopIds[route.stopIds.length - 1]));

  const first = net.stops.find((s) => s.id === route.stopIds[0])!;
  const maps = stopList.getByRole('link', { name: new RegExp(`^${en['maps.open']}: `) });
  await expect(maps).toHaveCount(route.stopIds.length);
  await expect(maps.first()).toHaveAccessibleName(`${en['maps.open']}: ${stopName(first.id)}`);
  await expect(maps.first()).toHaveAttribute(
    'href',
    `https://www.google.com/maps/search/?api=1&query=${first.lat.toFixed(6)},${first.lon.toFixed(6)}`,
  );
  await expect(maps.first()).toHaveAttribute('target', '_blank');

  const report = page.getByRole('link', { name: en.report });
  await expect(report).toHaveAttribute(
    'href',
    /^https:\/\/github\.com\/2002Bishwajeet\/kudla-bus\/issues\/new\?labels=data&title=[^&]+&body=/,
  );
  const url = new URL((await report.getAttribute('href'))!);
  expect(url.searchParams.get('title')).toContain('37A');
  expect(url.searchParams.get('body')).toContain('Route: 37A');
  expect(url.searchParams.get('body')).toContain(`Data version: ${net.version}`);
  await expect(page.getByRole('link', { name: en['report.email'] })).toHaveAttribute('href', /^mailto:\?subject=.+&body=/);

  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:recents') || '[]')))
    .toContainEqual({ kind: 'route', id: route.id, label: '37A' });
});

test('report is disabled with a hint while offline', async ({ page, context }) => {
  await page.goto('./#/routes');
  await expect(rows(page)).toHaveCount(net.routes.length);

  await context.setOffline(true);
  await routeLink(page, '37A').click();
  await expect(page.getByRole('button', { name: en.report })).toBeDisabled();
  await expect(page.getByRole('link', { name: en.report })).toHaveCount(0);
  await expect(main(page)).toContainText(en['report.offline']);
});

test('tapping a stop plans a trip to it; back keeps the filtered list', async ({ page }) => {
  await page.goto('./#/routes');
  await search(page).fill('37');
  await routeLink(page, '37A').click();
  await main(page).getByRole('list', { name: en['route.stops'] }).locator('a.list-item').first().click();
  await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${route.stopIds[0]}$`));

  await page.goBack();
  await page.getByRole('button', { name: en['action.back'] }).click();
  await expect(page).toHaveURL(/#\/routes$/);
  await expect(search(page)).toHaveValue('37');
});

test('an unknown route says so and links back to the list', async ({ page }) => {
  await page.goto('./#/route/no-such-route');
  await expect(main(page)).toContainText(en['route.notFound']);
  await main(page).getByRole('link', { name: en['route.all'] }).click();
  await expect(page).toHaveURL(/#\/routes$/);
});

test('evidence screenshots: routes list and route detail', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken at Pixel 5 only');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('./#/routes');
    await search(page).fill('37');
    await expect(routeLink(page, '37A')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`routes-list-${colorScheme}.png`), fullPage: true });

    await routeLink(page, '37A').click();
    await expect(page.getByRole('heading', { level: 1, name: plate('37A') })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`route-detail-${colorScheme}.png`), fullPage: true });
  }
});
