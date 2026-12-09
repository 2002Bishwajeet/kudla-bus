import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  STATE_BANK_BUS_STAND,
  chooseStop,
  en,
  failGeolocation,
  fill,
  KAIKAMBA,
  net,
  planEnd,
  planUrl,
  plate,
  prefix,
  searchDialog,
  settle,
  STATE_BANK,
  stopName,
  evidence,
  stillMap,
} from './helpers';

const TRIP_LINK = new RegExp(fill('aboutMin', { min: '\\d+' }));
const PLAN = planUrl(STATE_BANK, KAIKAMBA);
const route = net.routes.find((r) => r.number === '45C')!;
const ROUTE = `./#/route/${route.id}`;
const DESKTOP = { isMobile: false, hasTouch: false, deviceScaleFactor: 1 };

const rail = (page: Page) => page.locator('.rail');
const listPane = (page: Page) => page.locator('.pane-list');
const detailPane = (page: Page) => page.locator('.pane-detail');
const nav = (page: Page) => page.getByRole('navigation');
const plateLink = (scope: Locator, number: string) =>
  scope.getByRole('link').filter({ has: scope.page().getByRole('img', { name: plate(number), exact: true }) });
const stopCardLink = (scope: Locator) =>
  scope.getByRole('link').filter({ has: scope.page().getByRole('heading', { level: 2 }) }).first();
const tripCard = (scope: Locator, number: string) =>
  scope.getByRole('article').filter({ has: scope.page().getByRole('img', { name: plate(number), exact: true }) }).first();

async function expectNoSideScroll(page: Page, where = '') {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where)
    .toBeLessThanOrEqual(0);
}

async function expectNavKeepsFocus(page: Page, browserName: string) {
  test.skip(browserName !== 'chromium', 'Focus is checked once, in Chromium');
  await page.goto('./');
  for (const [key, hash] of [
    ['nav.plan', /#\/plan$/],
    ['nav.nearby', /#\/nearby$/],
  ] as const) {
    const tab = nav(page).getByRole('link', { name: en[key] });
    await tab.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(hash);
    await expect(tab, `${en[key]} keeps focus after switching tabs`).toBeFocused();
  }
}

async function expectRailListDetail(page: Page) {
  const [r, l, d] = await Promise.all([rail(page), listPane(page), detailPane(page)].map((x) => x.boundingBox()));
  expect(r && l && d, 'rail, list pane and detail pane are laid out').toBeTruthy();
  expect(r!.x).toBe(0);
  expect(r!.width).toBe(264);
  expect(r!.x + r!.width).toBeLessThanOrEqual(l!.x);
  expect(l!.x + l!.width).toBeLessThanOrEqual(d!.x);
  expect(l!.width).toBeGreaterThanOrEqual(320);
  expect(l!.width).toBeLessThanOrEqual(464);
  expect(d!.width, 'the detail pane has room for a route or a trip (#139)').toBeGreaterThanOrEqual(400);
}

const nearbyPane = (page: Page) => detailPane(page).locator('canvas').or(detailPane(page).getByText(en['pane.stop']));

test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
]) {
  test.describe(`desktop ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, ...DESKTOP });

    test('every tab shows the rail beside a list pane and a detail pane', async ({ page }) => {
      await page.goto('./');
      await expect(rail(page).getByRole('heading', { level: 1, name: 'Mangalore Bus' })).toBeVisible();
      await expect(rail(page).getByRole('button', { name: en['search.hint'] })).toBeVisible();

      for (const [key, hash, empty] of [
        ['nav.nearby', /#\/nearby$/, undefined],
        ['nav.plan', /#\/plan$/, 'pane.trip'],
        ['nav.routes', /#\/routes$/, 'pane.route'],
      ] as const) {
        const tab = nav(page).getByRole('link', { name: en[key] });
        await tab.click();
        await expect(page).toHaveURL(hash);
        await expect(tab).toHaveAttribute('aria-current', 'page');
        if (empty) await expect(detailPane(page)).toHaveText(en[empty]);
        else await expect(nearbyPane(page)).toBeVisible();
        await expectRailListDetail(page);
        await expectNoSideScroll(page, key);
      }

      const settings = nav(page).getByRole('link', { name: en['nav.settings'] });
      await settings.click();
      await expect(page).toHaveURL(/#\/settings$/);
      await expect(settings).toHaveAttribute('aria-current', 'page');
      await expect(listPane(page)).toHaveCount(0);
      const settingsBox = (await settings.boundingBox())!;
      expect(settingsBox.y + settingsBox.height, 'Settings sits at the bottom of the rail').toBeGreaterThan(
        viewport.height - 80,
      );
      const column = (await page.locator('main .settings').boundingBox())!;
      const vw = await page.evaluate(() => document.documentElement.clientWidth);
      expect(column.x + column.width / 2, 'Settings is centred in the content area').toBeCloseTo((264 + vw) / 2, 0);
    });

    test('long recent chips wrap and truncate inside the rail, each with a 48 px target', async ({ page }) => {
      const longest = [...net.stops].sort((a, b) => b.name.en.length - a.name.en.length).slice(0, 4);
      const recents = longest.map((s) => ({ kind: 'stop', id: s.id, label: s.name.en }));
      await page.addInitScript((r) => localStorage.setItem('mb:v1:recents', JSON.stringify(r)), recents);
      await page.goto('./');
      const chips = rail(page).getByRole('list', { name: en['nearby.shortcuts'] }).getByRole('link');
      await expect(chips).toHaveCount(recents.length);

      const box = (await rail(page).boundingBox())!;
      const edge = box.x + box.width;
      for (const chip of await chips.all()) {
        const b = (await chip.boundingBox())!;
        expect(b.x + b.width, 'chip ends inside the rail').toBeLessThanOrEqual(edge);
        expect(b.height + 12, 'chip with its tap area is 48 px').toBeGreaterThanOrEqual(48);
      }
      const rows = await chips.evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
      expect(rows, 'chips wrap onto more than one row').toBeGreaterThan(1);
      const railOverflow = await rail(page).evaluate((r) => r.scrollWidth - r.clientWidth);
      expect(railOverflow).toBeLessThanOrEqual(0);
      await expectNoSideScroll(page);
    });

    test('the rail search waits for the data and does not open on its own later', async ({ page }) => {
      let release: (value: void) => void = () => {};
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/data/network.json', async (r) => {
        await held;
        await r.continue();
      });
      await page.goto('./#/routes');
      const search = rail(page).getByRole('button', { name: en['search.hint'] });
      await expect(search).toBeDisabled();
      await search.click({ force: true });

      release();
      await expect(listPane(page)).toBeVisible();
      await expect(search).toBeEnabled();
      await settle(page);
      await expect(searchDialog(page)).toHaveCount(0);
    });

    test('a route link opens Routes with that route beside the list', async ({ page }) => {
      await page.goto(ROUTE);
      await expect(nav(page).getByRole('link', { name: en['nav.routes'] })).toHaveAttribute('aria-current', 'page');
      await expect(plateLink(listPane(page), '45C')).toHaveAttribute('aria-current', 'true');
      await expect(detailPane(page).getByRole('heading', { level: 2 }).first()).toHaveText(
        `${stopName(route.from)} → ${stopName(route.to)}`,
      );
      await expect(detailPane(page).getByRole('img', { name: plate('45C'), exact: true })).toBeVisible();
      await expectRailListDetail(page);
    });

    test('the rail search and the route filter are two named search landmarks', async ({ page }) => {
      await page.goto('./#/routes');
      await expect(page.getByRole('search')).toHaveCount(2);
      await expect(rail(page).getByRole('search', { name: en['search.hint'] })).toHaveCount(1);
      await expect(listPane(page).getByRole('search', { name: en['routes.search'] })).toHaveCount(1);
    });

    test('choosing a route fills the detail pane and moves focus there; Escape returns to it', async ({ page }) => {
      await page.goto('./#/routes');
      await page.getByRole('searchbox', { name: en['routes.search'] }).fill('45C');
      const item = plateLink(listPane(page), '45C');
      await item.click();

      await expect(page).toHaveURL(new RegExp(`#/route/${route.id}$`));
      await expect(item).toHaveAttribute('aria-current', 'true');
      const heading = detailPane(page).getByRole('heading', { level: 2 }).first();
      await expect(heading).toHaveText(`${stopName(route.from)} → ${stopName(route.to)}`);
      await expect(heading).toBeFocused();

      await page.keyboard.press('Escape');
      await expect(item).toBeFocused();
    });

    test('choosing a stop shows its buses and Plan from here', async ({ page }) => {
      await page.goto('./');
      await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      const card = stopCardLink(listPane(page));
      await expect(card).toHaveAttribute('href', /^#\/nearby\?stop=.+$/);
      const name = (await card.getByRole('heading', { level: 2 }).textContent())!;
      await card.click();

      await expect(page).toHaveURL(/#\/nearby\?stop=.+$/);
      await expect(card).toHaveAttribute('aria-current', 'true');
      const heading = detailPane(page).getByRole('heading', { level: 2 });
      await expect(heading).toHaveText(name);
      await expect(heading).toBeFocused();
      const buses = detailPane(page).getByRole('list', { name: fill('nearby.routesAt', { name }) });
      await expect(buses.getByRole('link').first()).toHaveAttribute('href', /^#\/route\/.+$/);
      await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(card).toBeFocused();
    });

    test('"All N buses" links to the stop beside the list (#134)', async ({ page }) => {
      await page.goto('./');
      const all = listPane(page)
        .getByRole('link', { name: new RegExp(`^${fill('nearby.allRoutes', { n: '\\d+' })}$`) })
        .first();
      await all.click();
      await expect(page).toHaveURL(/#\/nearby\?stop=.+$/);
      await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
    });

    test('Plan from here asks where to, then plans from that stop', async ({ page }) => {
      await page.goto('./');
      const card = stopCardLink(listPane(page));
      const stop = new URLSearchParams((await card.getAttribute('href'))!.split('?')[1]).get('stop')!;
      await card.click();
      const planFrom = detailPane(page).getByRole('button', { name: en['nearby.planFrom'] });

      await planFrom.click();
      const input = searchDialog(page).getByRole('searchbox', { name: en['search.hint'] });
      await expect(input).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(searchDialog(page)).toHaveCount(0);
      await expect(planFrom).toBeFocused();

      await planFrom.click();
      await chooseStop(page, KAIKAMBA);
      await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}&from=stop:${stop}$`));
      await expect(planEnd(page, 'plan.from')).toContainText(stopName(stop));
      await expect(planEnd(page, 'plan.to')).toContainText(stopName(KAIKAMBA));
    });

    test('choosing a trip shows its ride strip and Start trip in the detail pane', async ({ page }) => {
      await page.goto(PLAN);
      const first = listPane(page).getByRole('article').first();
      await expect(first).toBeVisible();
      await expect(listPane(page).getByRole('button', { name: en['trip.start'] })).toHaveCount(0);
      await expect(detailPane(page)).toHaveText(en['pane.trip']);

      const pick = first.getByRole('link', { name: TRIP_LINK });
      await pick.click();
      await expect(page).toHaveURL(/#\/plan\?.*trip=.+$/);
      await expect(pick).toHaveAttribute('aria-current', 'true');

      const trip = detailPane(page).getByRole('article');
      await expect(trip).toContainText(fill('plan.board', { stop: stopName(STATE_BANK) }));
      await expect(trip).toContainText(fill('plan.getOff', { stop: stopName(KAIKAMBA) }));
      await expect(trip.getByRole('button', { name: en['trip.start'] })).toBeVisible();
      await expect(trip.getByRole('heading', { level: 3 })).toBeFocused();

      await page.keyboard.press('Escape');
      await expect(pick).toBeFocused();
    });

    test('each trip link names its buses and changes, so no two read alike', async ({ page }) => {
      await page.goto(PLAN);
      const card = tripCard(listPane(page), '45C');
      await expect(card.getByRole('link', { name: TRIP_LINK })).toHaveAccessibleName(
        new RegExp(`^${plate('45C')}, ${TRIP_LINK.source}, ${en['plan.changes.0']}$`),
      );
      const links = listPane(page).getByRole('article').getByRole('link', { name: TRIP_LINK });
      const names = await links.evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')));
      expect(new Set(names).size).toBe(names.length);
    });

    test('a trip card in the list is one link; the chosen trip links its routes', async ({ page }) => {
      await page.goto(PLAN);
      const card = tripCard(listPane(page), '45C');
      await expect(plateLink(card, '45C')).toHaveCount(0);
      const box = (await card.getByRole('img', { name: plate('45C'), exact: true }).boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page).toHaveURL(/#\/plan\?.*trip=.+$/);

      await plateLink(detailPane(page), '45C').click();
      await expect(page).toHaveURL(new RegExp(`#/route/${route.id}$`));
    });

    test('the From and To search draws over the chosen trip', async ({ page }) => {
      await page.goto(PLAN);
      await listPane(page).getByRole('article').first().getByRole('link', { name: TRIP_LINK }).click();
      await expect(detailPane(page).getByRole('button', { name: en['trip.start'] })).toBeVisible();

      await planEnd(page, 'plan.from').click();
      await expect(searchDialog(page)).toBeVisible();
      const onTop = await searchDialog(page).evaluate((d) => {
        const r = d.getBoundingClientRect();
        return [0.25, 0.5, 0.75].flatMap((x) =>
          [0.05, 0.5].map((y) => d.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))),
        );
      });
      expect(onTop, 'nothing paints over the search').toEqual(Array(6).fill(true));
    });

    test('a filter change or a deep-linked trip leaves focus where it was', async ({ page }) => {
      await page.goto(PLAN);
      await tripCard(listPane(page), '45C').getByRole('link', { name: TRIP_LINK }).click();
      const start = detailPane(page).getByRole('button', { name: en['trip.start'] });
      await expect(detailPane(page).getByRole('heading', { level: 3 })).toBeFocused();

      const operator = listPane(page).getByRole('radio', { name: en[`operator.${route.operator}`] });
      await operator.focus();
      await page.keyboard.press('Space');
      await expect(operator).toBeChecked();
      await expect(listPane(page).getByRole('article').first()).toBeVisible();
      await expect(start).toBeVisible();
      await settle(page);
      await expect(operator).toBeFocused();

      await page.reload();
      await expect(start).toBeVisible();
      await settle(page);
      await expect(detailPane(page).getByRole('heading', { level: 3 })).not.toBeFocused();
    });

    test('the nav keeps focus when it switches tabs', async ({ page, browserName }) => {
      await expectNavKeepsFocus(page, browserName);
    });

    test('maps open in the detail pane, never in a modal sheet (#139)', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');
      const paneMap = detailPane(page).locator('canvas');
      const noSheet = async () => {
        await expect(page.getByRole('main').getByRole('button', { name: en['map.show'] })).toHaveCount(0);
        await expect(page.getByRole('dialog')).toHaveCount(0);
      };

      await page.goto('./');
      await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      await expect(paneMap).toBeVisible();
      await noSheet();
      await stopCardLink(listPane(page)).click();
      await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
      await expect(paneMap).toBeVisible();
      await noSheet();

      await page.goto(ROUTE);
      await expect(paneMap).toBeVisible();
      await noSheet();

      await page.goto(PLAN);
      await listPane(page).getByRole('article').first().getByRole('link', { name: TRIP_LINK }).click();
      await expect(detailPane(page).getByRole('button', { name: en['trip.start'] })).toBeVisible();
      await expect(paneMap).toBeVisible();
      await noSheet();
      const [start, map] = await Promise.all([
        detailPane(page).getByRole('button', { name: en['trip.start'] }).boundingBox(),
        paneMap.boundingBox(),
      ]);
      expect(start!.width, 'the filled button stops at 360 px').toBeLessThanOrEqual(360);
      expect(map!.width, 'the detail stops at 640 px').toBeLessThanOrEqual(640);
    });

    test('with location off, the detail pane maps no stops near an old fix (#139)', async ({ page }) => {
      await failGeolocation(page, 1);
      await page.addInitScript(
        (fix) => localStorage.setItem('mb:v1:lastfix', JSON.stringify(fix)),
        { lat: STATE_BANK_BUS_STAND.latitude, lon: STATE_BANK_BUS_STAND.longitude, t: 0 },
      );
      await page.goto('./');
      await expect(listPane(page).getByRole('region', { name: en['location.offTitle'] })).toBeVisible();
      await expect(detailPane(page).getByText(en['pane.stop'])).toBeVisible();
      await expect(detailPane(page).locator('canvas')).toHaveCount(0);
    });

    test('offline with no saved map, the detail pane says so in one line and draws no map (#139)', async ({ page }) => {
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
      await page.goto('./');
      await expect(listPane(page).getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      await expect(detailPane(page).getByText(en['pane.stop'])).toBeVisible();
      await expect(detailPane(page).locator('canvas')).toHaveCount(0);
      await expect(page.getByRole('status').getByRole('button', { name: en['action.reload'] })).toHaveCount(0);
    });

    test('the wheel over a map in the route pane scrolls the page, not the map (#139)', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');
      await page.goto(ROUTE);
      const map = detailPane(page).locator('canvas');
      await expect(map).toBeVisible();
      await map.hover();
      await page.mouse.wheel(0, 400);
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    });

    test('each trip in the list says where to board, so options compare at a glance (#139)', async ({ page }) => {
      await page.goto(PLAN);
      const cards = listPane(page).getByRole('article');
      await expect(cards.first()).toBeVisible();
      for (const card of await cards.all()) await expect(card).toContainText(new RegExp(fill('plan.board', { stop: '.+' })));
    });

    test('keyboard order runs rail, list, detail', async ({ page, browserName }) => {
      await page.goto(ROUTE);
      await expect(detailPane(page).getByRole('heading', { level: 2 }).first()).toBeVisible();
      const order = await page.evaluate(() => {
        const [r, l, d] = ['.rail', '.pane-list', '.pane-detail'].map((s) => document.querySelector(s)!);
        return [r.compareDocumentPosition(l), l.compareDocumentPosition(d)].map(
          (p) => (p & Node.DOCUMENT_POSITION_FOLLOWING) > 0,
        );
      });
      expect(order).toEqual([true, true]);

      // WebKit leaves links out of the Tab order unless the user turns that on.
      if (browserName !== 'chromium') return;
      await nav(page).getByRole('link', { name: en['nav.settings'] }).focus();
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('.pane-list'))).toBe(true);
    });
  });
}

test.describe('tablet 820×1180', () => {
  test.use({ viewport: { width: 820, height: 1180 }, ...DESKTOP });

  test('one centred 720 px column under a full-width top field, bottom nav bar', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
    const vw = await page.evaluate(() => document.documentElement.clientWidth);

    const main = (await page.getByRole('main').boundingBox())!;
    expect(main.width).toBe(720);
    expect(main.x).toBeCloseTo((vw - 720) / 2, 0);
    expect((await page.getByRole('banner').boundingBox())!.width).toBeCloseTo(vw, 0);
    expect((await page.getByRole('search').boundingBox())!.width).toBeCloseTo(vw, 0);

    await expect(nav(page).getByRole('link')).toHaveCount(3);
    const bar = (await nav(page).boundingBox())!;
    expect(bar.y + bar.height).toBeCloseTo(1180, 0);
    await expect(listPane(page)).toHaveCount(0);
    await expect(stopCardLink(page.getByRole('main'))).toHaveAttribute('href', /^#\/plan\?to=stop:.+$/);
  });
});

test.describe('phone 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('keeps the top bar, the bottom nav bar and one column', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('banner').getByRole('link', { name: en['nav.settings'] })).toBeVisible();
    await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
    await expect(nav(page).getByRole('link')).toHaveCount(3);
    const bar = (await nav(page).boundingBox())!;
    expect(bar.width).toBe(390);
    expect(bar.y + bar.height).toBeCloseTo(844, 0);
    await expect(listPane(page)).toHaveCount(0);
    await expect(stopCardLink(page.getByRole('main'))).toHaveAttribute('href', /^#\/plan\?to=stop:.+$/);

    await page.goto(ROUTE);
    await expect(page.getByRole('heading', { level: 1, name: plate('45C') })).toBeVisible();
    await expect(page.getByRole('button', { name: en['action.back'] })).toBeVisible();
    await expect(listPane(page)).toHaveCount(0);
    await expectNoSideScroll(page);

    const navFollowsMain = await page.evaluate(
      () =>
        (document.querySelector('main')!.compareDocumentPosition(document.querySelector('nav')!) &
          Node.DOCUMENT_POSITION_FOLLOWING) >
        0,
    );
    expect(navFollowsMain, 'the bottom nav bar comes after the content in reading order').toBe(true);
  });

  test('the nav keeps focus when it switches tabs', async ({ page, browserName }) => {
    await expectNavKeepsFocus(page, browserName);
  });

  test('search on Nearby measures from the live fix with storage blocked', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    await page.goto('./');
    await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
    await page.getByRole('button', { name: en['search.hint'] }).click();
    await searchDialog(page).getByRole('searchbox', { name: en['search.hint'] }).fill(stopName(KAIKAMBA));
    const result = searchDialog(page)
      .getByRole('region', { name: en['search.stops'] })
      .getByRole('button')
      .filter({ hasText: stopName(KAIKAMBA) })
      .first();
    await expect(result).toContainText(/\d\s?k?m\b/);
  });
});

test.describe('every width', () => {
  test.use(DESKTOP);

  test('no sideways scroll at any width from 320 to 1920 px', async ({ page }) => {
    for (const url of ['./#/nearby', PLAN, ROUTE, './#/settings']) {
      await page.goto(url);
      await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible();
      for (const width of [320, 390, 600, 820, 1023, 1024, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expectNoSideScroll(page, `${url} at ${width} px`);
      }
    }
  });
});

test.describe('evidence screenshots', () => {
  test.use(DESKTOP);

  test('Nearby, Plan, Routes and Settings on desktop and tablet, light and dark', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken once, in Chromium');
    test.slow();
    const shot = async (name: string) => {
      await page.mouse.move(0, 0);
      await evidence(page, testInfo, name);
    };

    for (const [size, viewport] of [
      ['desktop', { width: 1440, height: 900 }],
      ['tablet', { width: 820, height: 1180 }],
    ] as const) {
      await page.setViewportSize(viewport);
      const wide = size === 'desktop';

      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });

        await page.goto('./#/nearby');
        await expect(page.getByRole('main').getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
        await expect(page.getByText(en['locating'])).toHaveCount(0);
        if (wide) await stillMap(detailPane(page));
        await shot(`${size}-nearby-${colorScheme}`);

        if (wide) {
          await stopCardLink(listPane(page)).click();
          await expect(detailPane(page).getByRole('button', { name: en['nearby.planFrom'] })).toBeVisible();
          await stillMap(detailPane(page));
          await shot(`${size}-nearby-stop-${colorScheme}`);

          await rail(page).getByRole('button', { name: en['search.hint'] }).click();
          await searchDialog(page).getByRole('searchbox', { name: en['search.hint'] }).fill('kank');
          await expect(searchDialog(page).getByRole('region', { name: en['search.stops'] }).getByRole('button').first()).toBeVisible();
          await shot(`${size}-search-${colorScheme}`);
        }

        await page.goto(PLAN);
        const first = page.getByRole('main').getByRole('article').first();
        await expect(first).toBeVisible();
        if (wide) {
          await first.getByRole('link', { name: TRIP_LINK }).click();
          await expect(detailPane(page).getByRole('button', { name: en['trip.start'] })).toBeVisible();
          await stillMap(detailPane(page));
        }
        await shot(`${size}-plan-${colorScheme}`);

        if (wide) {
          await page.goto('./#/routes');
          await page.getByRole('searchbox', { name: en['routes.search'] }).fill('45C');
          await plateLink(listPane(page), '45C').click();
        } else {
          await page.goto(ROUTE);
        }
        await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toHaveText(
          `${stopName(route.from)} → ${stopName(route.to)}`,
        );
        if (wide) await stillMap(detailPane(page));
        await shot(`${size}-routes-${colorScheme}`);

        if (wide) {
          await page.goto(ROUTE);
          await expect(detailPane(page).getByRole('heading', { level: 2 }).first()).toBeVisible();
          await stillMap(detailPane(page));
          await shot(`${size}-route-link-${colorScheme}`);
        }

        await page.goto('./#/settings');
        await expect(page.getByRole('radio', { name: 'English' })).toBeVisible();
        await shot(`${size}-settings-${colorScheme}`);
      }
    }
  });

  test('two panes at exactly 1024×768, light and dark (#139)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken once, in Chromium');
    await page.setViewportSize({ width: 1024, height: 768 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      for (const [name, url] of [
        ['routes', ROUTE],
        ['nearby', './#/nearby'],
      ] as const) {
        await page.goto(url);
        await expect(listPane(page)).toBeVisible();
        await stillMap(detailPane(page));
        await expectRailListDetail(page);
        await page.mouse.move(0, 0);
        await evidence(page, testInfo, `desktop-1024-${name}-${colorScheme}`);
      }
      await page.goto(PLAN);
      await listPane(page).getByRole('article').first().getByRole('link', { name: TRIP_LINK }).click();
      await stillMap(detailPane(page));
      await page.mouse.move(0, 0);
      await evidence(page, testInfo, `desktop-1024-plan-${colorScheme}`);
    }
  });
});
