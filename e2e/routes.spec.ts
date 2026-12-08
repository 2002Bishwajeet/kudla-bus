import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Network } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const kn = read<Record<string, string>>('src/i18n/kn.json');
const hi = read<Record<string, string>>('src/i18n/hi.json');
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

test('the list says where bus numbers come from, with a link to the correction form, in every language', async ({ page }) => {
  await page.goto('./#/routes');
  for (const [lang, dict] of [['en', en], ['kn', kn], ['hi', hi]] as const) {
    await page.evaluate((l) => localStorage.setItem('mb:v1:lang', l), lang);
    await page.reload();
    await expect(main(page).getByText(dict['notice.data'])).toBeVisible();
    const fix = main(page).getByRole('link', { name: dict['notice.fix'] });
    await expect(fix).toHaveAttribute('target', '_blank');
    expect(new URL((await fix.getAttribute('href'))!).searchParams.get('template')).toBe('route-correction.yml');
  }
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

  const report = page.getByRole('link', { name: en['report.wrongBus'] });
  await expect(report).toHaveAttribute('target', '_blank');
  const url = new URL((await report.getAttribute('href'))!);
  expect(url.origin + url.pathname).toBe('https://github.com/2002Bishwajeet/kudla-bus/issues/new');
  const names = route.stopIds.map(stopName);
  expect(Object.fromEntries(url.searchParams)).toEqual({
    template: 'route-correction.yml',
    title: 'Wrong bus: 37A',
    shown: `37A: ${names[0]} → ${names[names.length - 1]}\nStops: ${names.join(', ')}`,
    version: net.version,
  });
  await expect(page.getByRole('link', { name: en['report.email'] })).toHaveCount(0);

  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:recents') || '[]')))
    .toContainEqual({ kind: 'route', id: route.id, label: '37A' });
});

test('report is disabled with a hint while offline', async ({ page, context }) => {
  await page.goto('./#/routes');
  await expect(rows(page)).toHaveCount(net.routes.length);

  await context.setOffline(true);
  await routeLink(page, '37A').click();
  await expect(page.getByRole('button', { name: en['report.wrongBus'] })).toBeDisabled();
  await expect(page.getByRole('link', { name: en['report.wrongBus'] })).toHaveCount(0);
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

test.describe('stops without a known location', () => {
  const HERE = { latitude: 12.88123, longitude: 74.84321 };
  const gapRoute = net.routes.find((r) => r.missing?.some((m) => m.after >= 0))!;
  const gapName = gapRoute.missing!.find((m) => m.after >= 0)!.names[0];
  const gapsAfter = (i: number) => (gapRoute.missing ?? []).filter((m) => m.after === i).flatMap((m) => m.names);
  const stopList = (page: Page) => main(page).getByRole('list', { name: en['route.stops'] });
  const gapRow = (page: Page) => stopList(page).getByRole('listitem').filter({ hasText: gapName }).filter({ hasText: en['route.unlocated'] }).first();
  const imHere = (page: Page) => gapRow(page).getByRole('button', { name: `${en['here.button']}: ${gapName}`, exact: true });
  const geoCalls = (page: Page) => page.evaluate(() => (window as unknown as { geoCalls: { n: number } }).geoCalls.n);

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const geo = navigator.geolocation;
      const calls = { n: 0 };
      Object.assign(window, { geoCalls: calls });
      const watch = geo.watchPosition.bind(geo);
      const once = geo.getCurrentPosition.bind(geo);
      geo.watchPosition = (...args: Parameters<Geolocation['watchPosition']>) => (calls.n++, watch(...args));
      geo.getCurrentPosition = (...args: Parameters<Geolocation['getCurrentPosition']>) => (calls.n++, once(...args));
    });
  });

  test.describe('with a good fix', () => {
    test.use({ geolocation: { ...HERE, accuracy: 12 }, permissions: ['geolocation'] });

    test('route detail lists unlocated stops in place, and I am here drafts a stop-location issue only on a tap', async ({ page }, testInfo) => {
      await page.goto(`./#/route/${gapRoute.id}`);
      const expected = [...gapsAfter(-1), ...gapRoute.stopIds.flatMap((id, i) => [stopName(id), ...gapsAfter(i)])];
      const names = await stopList(page).locator('.list-item-text').allInnerTexts();
      expect(names.map((n) => n.split('\n')[0])).toEqual(expected);
      await expect(gapRow(page)).toContainText(en['route.unlocated']);
      await expect(gapRow(page).getByRole('link')).toHaveCount(0);
      await expect(main(page)).toContainText(en['here.privacy']);
      expect(await geoCalls(page)).toBe(0);

      await imHere(page).click();
      await expect(imHere(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(gapRow(page).getByRole('status')).toHaveText(fill('here.found', { m: 12 }));
      expect(await geoCalls(page)).toBeGreaterThan(0);

      const send = gapRow(page).getByRole('link', { name: en['here.send'] });
      const url = new URL((await send.getAttribute('href'))!);
      expect(url.origin + url.pathname).toBe('https://github.com/2002Bishwajeet/kudla-bus/issues/new');
      expect(url.searchParams.get('template')).toBe('stop-location.yml');
      expect(url.searchParams.get('title')).toBe(`Stop location: ${gapName}`);
      expect(url.searchParams.get('stop')).toBe(gapName);
      expect(url.searchParams.get('route')).toBe(gapRoute.number);
      expect(url.searchParams.get('coordinates')).toBe('12.88123, 74.84321');
      expect(url.searchParams.get('details')).toContain('Accuracy: 12 m');
      await expect(send).toHaveAttribute('target', '_blank');
      await expect(gapRow(page).getByRole('link', { name: en['report.email'] })).toHaveCount(0);

      if (testInfo.project.name !== 'android-chromium') return;
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: testInfo.outputPath(`route-gaps-${colorScheme}.png`), fullPage: true });
      }
    });

    test('reports an approximate stop under its English name when the app is in Kannada', async ({ page }) => {
      const stop = net.stops.find((s) => s.approx && s.name.kn)!;
      const onRoute = net.routes.find((r) => r.stopIds.includes(stop.id))!;
      await page.addInitScript(() => localStorage.setItem('mb:v1:lang', 'kn'));
      await page.goto(`./#/route/${onRoute.id}`);
      await main(page).getByRole('button', { name: `${kn['here.button']}: ${stop.name.kn}`, exact: true }).first().click();
      const url = new URL((await main(page).getByRole('link', { name: kn['here.send'] }).getAttribute('href'))!);
      expect(url.searchParams.get('title')).toBe(`Stop location: ${stop.name.en}`);
      expect(url.searchParams.get('stop')).toBe(stop.name.en);
    });
  });

  test.describe('with location denied', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        const deny = (_ok: unknown, err?: (e: { code: number; message: string }) => void) => {
          setTimeout(() => err?.({ code: 1, message: 'User denied Geolocation' }));
          return 1;
        };
        Object.defineProperty(navigator, 'geolocation', {
          configurable: true,
          value: { watchPosition: deny, getCurrentPosition: deny, clearWatch() {} },
        });
      });
    });

    test('shows how to turn location on next to Try again', async ({ page }, testInfo) => {
      await page.goto(`./#/route/${gapRoute.id}`);
      await imHere(page).click();
      await expect(gapRow(page).getByRole('status')).toHaveText(en['here.off']);
      await gapRow(page).getByText(en['location.howOn']).click();
      const steps = testInfo.project.name === 'android-chromium' ? 'location.help.androidBrowser' : 'location.help.iphoneBrowser';
      await expect(gapRow(page).getByText(en[steps])).toBeVisible();
      await expect(gapRow(page).getByRole('button', { name: en['action.retry'] })).toBeVisible();
    });
  });

  test.describe('with a rough fix', () => {
    test.use({ geolocation: { ...HERE, accuracy: 200 }, permissions: ['geolocation'] });

    test('says the fix is rough and offers Try again or Send anyway', async ({ page }) => {
      await page.goto(`./#/route/${gapRoute.id}`);
      await imHere(page).click();
      await expect(gapRow(page).getByRole('status')).toHaveText(fill('here.rough', { m: 200 }));
      await expect(gapRow(page).getByRole('button', { name: en['action.retry'] })).toBeVisible();
      await expect(gapRow(page).getByRole('link', { name: en['here.sendAnyway'] })).toHaveAttribute('href', /template=stop-location\.yml/);
    });
  });
});
