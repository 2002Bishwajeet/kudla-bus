import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  evidence,
  evidenceBoth,
  en,
  failGeolocation,
  fill,
  gapName,
  gapRoute,
  gapRow,
  HERE,
  imHere,
  net,
  plate,
  prefix,
  read,
  shootGapRow,
  stopName,
} from './helpers';

const kn = read<Record<string, string>>('src/i18n/kn.json');
const hi = read<Record<string, string>>('src/i18n/hi.json');

const route = net.routes.find((r) => r.number === '45C')!;
const fare = net.fares.find((f) => f.operator === route.operator)!;

const main = (page: Page) => page.getByRole('main');
const rows = (page: Page) => main(page).getByRole('listitem');
const search = (page: Page) => page.getByRole('searchbox', { name: en['routes.search'] });
const routeLink = (page: Page, number: string) =>
  main(page).getByRole('link').filter({ has: page.getByRole('img', { name: plate(number), exact: true }) });

test('the list shows every route and the search narrows it by number', async ({ page }, testInfo) => {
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
  if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'routes-none');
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
  await expect(routeLink(page, '45C')).toBeVisible();
});

test('route detail shows stops, frequency, fare and a prefilled report link', async ({ page }) => {
  await page.goto('./#/routes');
  await search(page).fill('45C');
  await routeLink(page, '45C').click();

  await expect(page).toHaveURL(new RegExp(`#/route/${route.id}$`));
  await expect(page.getByRole('heading', { level: 1, name: plate('45C') })).toBeVisible();
  await expect(main(page).getByRole('heading', { level: 2 }).first()).toHaveText(
    `${stopName(route.from)} → ${stopName(route.to)}`,
  );
  await expect(main(page)).toContainText(en['operator.private']);
  await expect(main(page)).toContainText(fill('everyMin', { min: route.headwayMin! }));
  await expect(main(page)).toContainText(fill('fareFrom', { inr: fare.minimumInr }));
  await expect(main(page)).toContainText(fill(fare.studentNote || 'studentOff', { pct: fare.studentDiscountPct! }));

  const stopList = main(page).getByRole('list', { name: en['route.stops'] });
  const stops = stopList.locator('a.list-item');
  await expect(stops).toHaveCount(route.stopIds.length);
  await expect(stops.first()).toHaveAccessibleName(fill('route.planTo', { stop: stopName(route.stopIds[0]) }));
  await expect(stops.last()).toHaveText(stopName(route.stopIds[route.stopIds.length - 1]));

  const first = net.stops.find((s) => s.id === route.stopIds[0])!;
  const maps = stopList.getByRole('link', { name: new RegExp(`^(${en['maps.open']}|${en['maps.find']}): `) });
  await expect(maps).toHaveCount(route.stopIds.length);
  const approx = net.stops.find((s) => s.approx && route.stopIds.includes(s.id))!;
  await expect(stopList.getByRole('link', { name: `${en['maps.find']}: ${stopName(approx.id)}`, exact: true }).first()).toBeVisible();
  await expect(maps.first()).toHaveAccessibleName(`${en['maps.open']}: ${stopName(first.id)}`);
  await expect(maps.first()).toHaveAttribute(
    'href',
    `https://www.google.com/maps/search/?api=1&query=${first.lat.toFixed(6)},${first.lon.toFixed(6)}`,
  );
  await expect(maps.first()).toHaveAttribute('target', '_blank');

  const report = page.getByRole('link', { name: en['report.wrongBus'] });
  await expect(report).toHaveAttribute('target', '_blank');
  const url = new URL((await report.getAttribute('href'))!);
  expect(url.origin + url.pathname).toBe('https://github.com/2002Bishwajeet/mangalore-bus/issues/new');
  const names = route.stopIds.map(stopName);
  expect(Object.fromEntries(url.searchParams)).toEqual({
    template: 'route-correction.yml',
    title: 'Wrong bus: 45C',
    shown: `45C: ${names[0]} → ${names[names.length - 1]}\nStops: ${names.join(', ')}`,
    version: net.version,
  });
  await expect(page.getByRole('link', { name: en['report.email'] })).toHaveCount(0);

  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:recents') || '[]')))
    .toContainEqual({ kind: 'route', id: route.id, label: '45C' });
});

test('report is disabled with a hint while offline', async ({ page, context }) => {
  await page.goto('./#/routes');
  await expect(rows(page)).toHaveCount(net.routes.length);

  await context.setOffline(true);
  await routeLink(page, '45C').click();
  await expect(page.getByRole('button', { name: en['report.wrongBus'] })).toBeDisabled();
  await expect(page.getByRole('link', { name: en['report.wrongBus'] })).toHaveCount(0);
  await expect(main(page)).toContainText(en['report.offline']);
});

test('tapping a stop plans a trip to it; back keeps the filtered list', async ({ page }) => {
  await page.goto('./#/routes');
  await search(page).fill('45C');
  await routeLink(page, '45C').click();
  await main(page).getByRole('list', { name: en['route.stops'] }).locator('a.list-item').first().click();
  await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${route.stopIds[0]}$`));

  await page.goBack();
  await page.getByRole('button', { name: en['action.back'] }).click();
  await expect(page).toHaveURL(/#\/routes$/);
  await expect(search(page)).toHaveValue('45C');
});

test('an unknown route says so and links back to the list', async ({ page }, testInfo) => {
  await page.goto('./#/route/no-such-route');
  await expect(main(page)).toContainText(en['route.notFound']);
  if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'route-not-found');
  await expect(page.getByRole('img', { name: plate('no-such-route') })).toHaveCount(0);
  await expect(page).toHaveTitle('Mangalore Bus: city bus routes, stops & timings');
  await main(page).getByRole('link', { name: en['route.all'] }).click();
  await expect(page).toHaveURL(/#\/routes$/);
});

test('evidence screenshots: routes list and route detail', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken at Pixel 5 only');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('./#/routes');
    await search(page).fill('45C');
    await expect(routeLink(page, '45C')).toBeVisible();
    await evidence(page, testInfo, `routes-list-${colorScheme}`);

    await routeLink(page, '45C').click();
    await expect(page.getByRole('heading', { level: 1, name: plate('45C') })).toBeVisible();
    await evidence(page, testInfo, `route-detail-${colorScheme}`);
  }
});

test('the list badges only KSRTC routes and tells apart routes that share both ends (#136)', async ({ page }, testInfo) => {
  await page.goto('./#/routes');
  const ksrtc = net.routes.filter((r) => r.operator === 'ksrtc');
  await expect(rows(page).getByText(en['operator.ksrtc'], { exact: true })).toHaveCount(ksrtc.length);
  await expect(rows(page).getByText(en['operator.private'], { exact: true })).toHaveCount(0);

  await search(page).fill('1');
  const via = (number: string) => routeLink(page, number).getByText(prefix('routes.via'));
  await expect(via('1B')).toBeVisible();
  await expect(via('1C')).toBeVisible();
  expect(await via('1B').textContent()).not.toBe(await via('1C').textContent());

  if (testInfo.project.name !== 'android-chromium') return;
  await search(page).fill('');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await evidence(page, testInfo, `routes-list-all-${colorScheme}`);
  }
});

test.describe('on a 390 × 844 phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const stopList = (page: Page) => main(page).getByRole('list', { name: en['route.stops'] });

  test('the route page shows at least five stops before scrolling (#136)', async ({ page }) => {
    // The one-time iOS home-screen banner (offline.spec.ts) sits above the page until "Got it".
    await page.addInitScript(() => localStorage.setItem('mb:v1:iosBanner', 'true'));
    await page.goto(`./#/route/${route.id}`);
    const stops = stopList(page).getByRole('listitem');
    await expect(stops.first()).toBeVisible();
    const navTop = (await page.locator('.nav-bar').boundingBox())!.y;
    const bottoms = await stops.evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().bottom));
    expect(bottoms.filter((bottom) => bottom <= navTop).length).toBeGreaterThanOrEqual(5);
  });

  test('an approximate stop shows a solid ring and a one-line note, down to 320 px (#136)', async ({ page }) => {
    await page.goto(`./#/route/${route.id}`);
    const row = stopList(page).locator('li.approx').first();
    const ring = await row.locator('.list-item').evaluate((item) => {
      const dot = getComputedStyle(item, '::after');
      return `${dot.borderTopWidth} ${dot.borderTopStyle}`;
    });
    expect(ring).toBe('2px solid');

    const note = row.getByText(en['route.approx'], { exact: true });
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const lineHeight = await note.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
      expect((await note.boundingBox())!.height, `one line at ${width} px`).toBeLessThanOrEqual(lineHeight + 1);
    }
  });

  test('a private route row keeps its plate and ends on one line at 320 px (#136)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto('./#/routes');
    const link = routeLink(page, route.number);
    const plateBox = (await link.locator('.plate').boundingBox())!;
    const textBox = (await link.locator('.list-item-text').boundingBox())!;
    expect(textBox.x).toBeGreaterThan(plateBox.x + plateBox.width);
  });
});

test('a route with mostly approximate stops says so once, and a timed route shows its next buses in a card (#136)', async ({ page }, testInfo) => {
  const approx = (id: string) => !!net.stops.find((s) => s.id === id)!.approx;
  const timed = net.routes.find((r) => r.departures?.length && r.stopIds.filter(approx).length * 2 > r.stopIds.length)!;
  await page.goto(`./#/route/${timed.id}`);
  const stopList = main(page).getByRole('list', { name: en['route.stops'] });
  await expect(main(page).getByText(en['route.mostApprox'])).toBeVisible();
  await expect(stopList.locator('li.approx').first()).toBeVisible();
  await expect(stopList.getByText(en['route.approx'], { exact: true })).toHaveCount(0);

  const from = stopName(timed.departures![0].fromStopId);
  await expect(main(page).getByText(fill('route.nextFrom', { stop: from, times: '' }).trim())).toBeVisible();

  if (testInfo.project.name !== 'android-chromium') return;
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await evidence(page, testInfo, `route-mostly-approx-${colorScheme}`);
  }
});

test.describe('stops without a known location', () => {
  const gapsAfter = (i: number) => (gapRoute.missing ?? []).filter((m) => m.after === i).flatMap((m) => m.names);
  const stopList = (page: Page) => main(page).getByRole('list', { name: en['route.stops'] });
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
      const names = async () => (await stopList(page).locator('.list-item-text').allInnerTexts()).map((n) => n.split('\n')[0]);
      await expect.poll(names).toEqual(expected);
      await expect(gapRow(page)).toContainText(en['route.unlocated']);
      await expect(gapRow(page).getByRole('link')).toHaveCount(0);
      await expect(main(page)).not.toContainText(en['here.privacy']);
      expect(await geoCalls(page)).toBe(0);

      await imHere(page).click();
      await expect(imHere(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(gapRow(page)).toContainText(en['here.privacy']);
      await expect(gapRow(page).getByRole('status')).toHaveText(fill('here.found', { m: 12 }));
      expect(await geoCalls(page)).toBeGreaterThan(0);

      const send = gapRow(page).getByRole('link', { name: en['here.send'] });
      await expect(gapRow(page)).toContainText(en['here.sendNote']);
      const url = new URL((await send.getAttribute('href'))!);
      expect(url.origin + url.pathname).toBe('https://github.com/2002Bishwajeet/mangalore-bus/issues/new');
      expect(url.searchParams.get('template')).toBe('stop-location.yml');
      expect(url.searchParams.get('title')).toBe(`Stop location: ${gapName()}`);
      expect(url.searchParams.get('stop')).toBe(gapName());
      expect(url.searchParams.get('route')).toBe(gapRoute.number);
      expect(url.searchParams.get('coordinates')).toBe('12.88123, 74.84321');
      expect(url.searchParams.get('details')).toContain('Accuracy: 12 m');
      await expect(send).toHaveAttribute('target', '_blank');
      await expect(gapRow(page).getByRole('link', { name: en['report.email'] })).toHaveCount(0);

      if (testInfo.project.name !== 'android-chromium') return;
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await evidence(page, testInfo, `route-gaps-${colorScheme}`);
      }
    });

    test('the timeline meets the first and last dots and runs on through an open I am here panel (#101)', async ({ page }, testInfo) => {
      const approx = (id: string) => !!net.stops.find((s) => s.id === id)!.approx;
      const ends = net.routes.find((r) => !r.missing && [r.stopIds[0], r.stopIds[1], r.stopIds.at(-1)!].every(approx))!;
      await page.goto(`./#/route/${ends.id}`);
      const rows = stopList(page).getByRole('listitem');
      const [first, second, last] = [rows.first(), rows.nth(1), rows.last()];
      const line = (row: Locator) =>
        row.evaluate((li) => {
          const item = li.querySelector('.list-item')!.getBoundingClientRect();
          const drawn = getComputedStyle(li.querySelector('.list-item-text')!, '::before');
          const bottom = li.getBoundingClientRect().bottom - item.top;
          const from = parseFloat(drawn.top);
          return { from, to: Math.min(from + parseFloat(drawn.height), bottom), dot: item.height / 2, bottom };
        });
      const openHere = async (row: Locator) => {
        await row.getByRole('button', { name: new RegExp(`^${en['here.button']}: `) }).click();
        await expect(row.getByRole('status')).toHaveText(fill('here.found', { m: 12 }));
        await expect(stopList(page).getByRole('status')).toHaveCount(1);
        const measured = await line(row);
        expect(measured.bottom).toBeGreaterThan(2 * measured.dot + 40);
        return measured;
      };

      const top = await openHere(first);
      expect(top.from).toBeCloseTo(top.dot, 0);
      expect(top.to).toBeCloseTo(top.bottom, 0);
      const middle = await openHere(second);
      expect(middle.from).toBe(0);
      expect(middle.to).toBeCloseTo(middle.bottom, 0);
      const end = await openHere(last);
      expect(end.from).toBe(0);
      expect(end.to).toBeCloseTo(end.dot, 0);

      if (testInfo.project.name !== 'android-chromium') return;
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await evidence(page, testInfo, `route-timeline-here-${colorScheme}`);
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
    test.beforeEach(({ page }) => failGeolocation(page, 1));

    test('shows how to turn location on next to Try again', async ({ page }, testInfo) => {
      await page.goto(`./#/route/${gapRoute.id}`);
      await imHere(page).click();
      await expect(gapRow(page).getByRole('status')).toHaveText(en['here.off']);
      await gapRow(page).getByText(en['location.howOn']).click();
      const steps = testInfo.project.name === 'android-chromium' ? 'location.help.androidBrowser' : 'location.help.iphoneBrowser';
      await expect(gapRow(page).getByText(en[steps])).toBeVisible();
      await expect(gapRow(page).getByRole('button', { name: en['action.retry'] })).toBeVisible();
      if (testInfo.project.name === 'android-chromium') await shootGapRow(page, testInfo, 'here-off');
    });
  });

  test.describe('with location allowed but no fix', () => {
    test.use({ permissions: ['geolocation'] });
    test.beforeEach(({ page }) => failGeolocation(page, 2));

    test('says it could not get a fix and offers Try again, without the turn-on steps', async ({ page }) => {
      await page.goto(`./#/route/${gapRoute.id}`);
      await imHere(page).click();
      await expect(gapRow(page).getByRole('status')).toHaveText(en['here.off']);
      await expect(gapRow(page).getByRole('button', { name: en['action.retry'] })).toBeVisible();
      await expect(gapRow(page).getByText(en['location.howOn'])).toHaveCount(0);
    });
  });

  test.describe('with a rough fix', () => {
    test.use({ geolocation: { ...HERE, accuracy: 200 }, permissions: ['geolocation'] });

    test('says the fix is rough and offers Try again or Send anyway', async ({ page }, testInfo) => {
      await page.goto(`./#/route/${gapRoute.id}`);
      await imHere(page).click();
      await expect(gapRow(page).getByRole('status')).toHaveText(fill('here.rough', { m: 200 }));
      await expect(gapRow(page).getByRole('button', { name: en['action.retry'] })).toBeVisible();
      await expect(gapRow(page).getByRole('link', { name: en['here.sendAnyway'] })).toHaveAttribute('href', /template=stop-location\.yml/);
      if (testInfo.project.name === 'android-chromium') await shootGapRow(page, testInfo, 'here-rough');
    });
  });
});
