import { expect, test, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { haversine } from '../src/routing/geo';
import { plan } from '../src/routing/plan';
import { advance, ALERT_METRES, rides, type ActiveTrip } from '../src/trip';
import { evidence, cards, DESKTOP, en, fill, KAIKAMBA, net, noWebGL, plate, planUrl, serviceWorkerReady, settle, STATE_BANK, stillMap } from './helpers';

const stop = (id: string) => net.stops.find((s) => s.id === id)!;
const coords = (id: string) => ({ latitude: stop(id).lat, longitude: stop(id).lon });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:trip')!));
const main = (page: Page) => page.getByRole('main');
const handle = (page: Page) => page.getByRole('button', { name: en['sheet.handle'] });
const stopList = (page: Page) => page.getByRole('region', { name: en['trip.progress'] });
const toGo = (n: number) => `${n} ${en[n === 1 ? 'trip.stopToGo' : 'trip.stopsToGo']}`;
const passedFold = (page: Page) => stopList(page).getByRole('button', { name: new RegExp(fill('trip.stopsPassed', { n: '\\d+' })) });
const fontPx = (l: Locator) => l.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));

async function startTrip(page: Page) {
  await page.goto(planUrl(STATE_BANK, KAIKAMBA));
  await expect(cards(page).first()).toBeVisible();
  if (await page.locator('.pane-list').count()) await cards(page).first().getByRole('link').first().click();
  await main(page).getByRole('button', { name: en['trip.start'] }).first().click();
  await expect(page).toHaveURL(/#\/trip$/);
}

/** Stops on the ride where the bus is clear of the get-off alert, each at its own spot. */
function quietStops(ids: string[]) {
  const unique = (id: string, i: number) => ids.every((o, j) => j === i || haversine(stop(o), stop(id)) > 0);
  return ids
    .slice(0, -2)
    .map((id, i) => ({ id, passed: i, left: ids.length - 1 - i, unique: unique(id, i) }))
    .filter((s) => s.unique && ids.slice(-2).every((o) => haversine(stop(s.id), stop(o)) > ALERT_METRES));
}

/** The stop list is in the sheet's pulled-up part on the map, and always shown in the list layout. */
async function showStops(page: Page) {
  if (await handle(page).isVisible()) await handle(page).click();
  await expect(stopList(page)).toBeVisible();
}

async function hideStops(page: Page) {
  if (await handle(page).isVisible()) await handle(page).click();
}

/** Screenshots the map-first trip in light and dark, each once the map is redrawn in that scheme and at rest. */
async function shootSchemes(page: Page, testInfo: TestInfo, name: string) {
  await stillMap(main(page));
  for (const colorScheme of ['light', 'dark'] as const) {
    const drawn = await main(page).locator('canvas').elementHandle();
    const dark = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
    await page.emulateMedia({ colorScheme });
    if (dark !== (colorScheme === 'dark')) await expect.poll(() => drawn!.evaluate((c) => c.isConnected)).toBe(false);
    await stillMap(main(page));
    await evidence(page, testInfo, `${name}-${colorScheme}`);
  }
}

const MAP_FILES = /\/assets\/(map|maplibre-gl-worker)-|\/map\/style-/;

test.use({ permissions: ['geolocation', 'notifications'], geolocation: coords(STATE_BANK) });

test('a trip started far from the route waits for boarding: nothing passed, no alert (#77)', async ({ page, context }, testInfo) => {
  const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
  const ride = rides(option)[0];
  await context.setGeolocation({ latitude: stop(ride.alightStopId).lat + 0.05, longitude: stop(ride.alightStopId).lon });

  await startTrip(page);
  const number = net.routes.find((r) => r.id === ride.routeId)!.number;
  const board = fill('trip.boardAt', { stop: stop(ride.boardStopId).name.en, route: plate(number) });
  await expect(page.getByRole('heading', { level: 2, name: board })).toBeVisible();
  await expect(page.getByText(fill('trip.thenGetOff', { stop: stop(ride.alightStopId).name.en }))).toBeVisible();
  await expect(page.getByText(new RegExp(fill('trip.fromRoute', { distance: '.+' })))).toBeVisible();
  await expect(page.getByText(en['trip.keepOpen'])).toBeVisible();
  await expect(page.getByText(en['trip.stopsToGo'], { exact: true })).toHaveCount(0);
  await settle(page);

  await expect(page.getByText(en['trip.passed'], { exact: true })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await saved(page)).toMatchObject({ phase: 'toBoard', passed: -1 });

  await shootSchemes(page, testInfo, 'trip-far');

  await context.setGeolocation({ ...coords(ride.boardStopId), accuracy: 600 });
  await expect(page.getByText(en.locating)).toBeVisible();
  expect(await saved(page)).toMatchObject({ phase: 'toBoard', passed: -1 });
});

test('a trip started on the bus, past the next stop, tracks from the first fix (#84)', async ({ page, context }) => {
  const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
  test.skip(!option || option.changes > 0, 'No direct bus from State Bank to Katipalla Kaikamba');
  const ids = rides(option)[0].stopIds;
  const last = ids.length - 1;
  const along = (k: number) => {
    const [a, b] = [stop(ids[k]), stop(ids[k + 1])];
    return { lat: a.lat + 0.7 * (b.lat - a.lat), lon: a.lon + 0.7 * (b.lon - a.lon) };
  };
  const seg = ids
    .slice(1, -2)
    .map((_, i) => i + 1)
    .find((k) => ids.every((id, i) => haversine(stop(id), along(k)) > (i >= last - 1 ? ALERT_METRES : 150)));
  test.skip(seg === undefined, 'No stretch of the ride is clear of stops');
  const onBus = along(seg!);
  await context.setGeolocation({ latitude: onBus.lat, longitude: onBus.lon });

  await startTrip(page);

  const count = page.getByText(toGo(last - seg!), { exact: true });
  await expect(count).toBeVisible();
  expect(await saved(page)).toMatchObject({ phase: 'onBoard', boarded: 0, passed: seg });
  const exit = page.getByRole('heading', { level: 2, name: fill('plan.getOff', { stop: stop(ids[last]).name.en }) });
  expect(await fontPx(count.getByText(String(last - seg!), { exact: true }))).toBeGreaterThan(await fontPx(exit));
  await expect(page.getByText(fill('trip.nextStop', { stop: stop(ids[seg! + 1]).name.en }))).toBeVisible();

  await showStops(page);
  await expect(passedFold(page)).toHaveAccessibleName(fill('trip.stopsPassed', { n: seg! + 1 }));
  await expect(passedFold(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText(en['trip.passed'], { exact: true })).toHaveCount(0);
  await expect(stopList(page).locator('[aria-current="step"]')).toContainText(stop(ids[seg! + 1]).name.en);
  await passedFold(page).click();
  await expect(page.getByText(en['trip.passed'], { exact: true })).toHaveCount(seg! + 1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the get-off alert fires one stop before the exit, and only once', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'android-chromium', 'Notifications and vibration are spied on in Chromium');
  const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
  test.skip(!option || option.changes > 0, 'No direct bus from State Bank to Katipalla Kaikamba');

  const ids = rides(option)[0].stopIds;
  const beforeExit = ids[ids.length - 2];
  const quiet = quietStops(ids);
  test.skip(!quiet.length, 'Every stop on the ride is within the alert radius');

  await page.addInitScript(() => {
    const calls: unknown[][] = [];
    Object.assign(window, { alerts: calls });
    ServiceWorkerRegistration.prototype.showNotification = function (title, options) {
      calls.push(['notify', title, options?.tag]);
      return Promise.resolve();
    };
    Navigator.prototype.vibrate = function (pattern) {
      calls.push(['vibrate', pattern]);
      return true;
    };
  });
  const alerts = () => page.evaluate(() => (window as unknown as { alerts: unknown[][] }).alerts);

  await page.goto(planUrl(STATE_BANK, KAIKAMBA));
  await serviceWorkerReady(page);
  await cards(page).first().getByRole('button', { name: en['trip.start'] }).click();
  await expect(page).toHaveURL(/#\/trip$/);
  const exit = page.getByRole('heading', { level: 2, name: fill('plan.getOff', { stop: stop(KAIKAMBA).name.en }) });
  await expect(exit).toBeVisible();
  await showStops(page);
  await expect(page.getByText(en['trip.keepOpen'])).toBeVisible();
  await hideStops(page);

  for (const s of [quiet[0], quiet[quiet.length - 1]]) {
    await context.setGeolocation(coords(s.id));
    await expect.poll(() => saved(page)).toMatchObject({ phase: 'onBoard', passed: s.passed });
    await expect(page.getByText(toGo(s.left), { exact: true })).toBeVisible();
    expect(await alerts()).toEqual([]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }

  await context.setGeolocation(coords(beforeExit));
  await expect(page.getByRole('alert')).toContainText(en.getOffSoon);
  await expect.poll(alerts).toEqual([
    ['vibrate', [200, 100, 200]],
    ['notify', en.getOffSoon, 'get-off'],
  ]);

  await shootSchemes(page, testInfo, 'trip');

  await context.setGeolocation(coords(KAIKAMBA));
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await alerts()).toHaveLength(2);

  await page.reload();
  await expect(exit).toBeVisible();
  await expect(page.getByText(toGo(0), { exact: true })).toBeVisible();
  await settle(page);
  expect(await alerts()).toEqual([]);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('button', { name: en['trip.end'] }).click();
  await expect(page).toHaveURL(/#\/plan\?/);
  expect(await page.evaluate(() => localStorage.getItem('mb:v1:trip'))).toBe('null');
  await expect(page.getByRole('status').getByText(en['trip.ended'])).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await evidence(page, testInfo, `trip-ended-${colorScheme}`);
  }

  await page.getByRole('status').getByRole('button', { name: en['action.undo'] }).click();
  await expect(page).toHaveURL(/#\/trip$/);
  await expect(exit).toBeVisible();
  expect(await saved(page)).toMatchObject({ phase: 'arrived' });
});

test.describe('map first (#78)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');

  const exitSheet = (page: Page) => page.getByRole('region', { name: fill('plan.getOff', { stop: stop(KAIKAMBA).name.en }) });
  const canvas = (page: Page) => main(page).locator('canvas');
  const control = (page: Page, key: string) => main(page).getByRole('button', { name: en[key], exact: true });

  test('the trip opens on the map with the sheet over it; pulling the sheet up shows the stops', async ({ page }) => {
    const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
    await startTrip(page);
    await expect(canvas(page)).toBeVisible();
    await expect(exitSheet(page).getByRole('button', { name: en['trip.end'] })).toBeVisible();
    await expect(main(page).getByRole('button', { name: en['map.show'] })).toHaveCount(0);
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(stopList(page)).toHaveCount(0);

    const box = (await handle(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 120, { steps: 8 });
    await page.mouse.up();
    await expect(handle(page)).toHaveAttribute('aria-expanded', 'true');
    const stops = rides(option).reduce((n, r) => n + r.stopIds.length, 0);
    await expect(stopList(page).getByRole('listitem')).toHaveCount(stops);

    await handle(page).press('Enter');
    await expect(stopList(page)).toHaveCount(0);
  });

  test('the map follows me; a pan stops it, the button resumes it, and only its tap asks for motion', async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(window, { motion: 0 });
      Object.assign(DeviceOrientationEvent, {
        requestPermission: () => ((window as unknown as { motion: number }).motion++, Promise.resolve('granted')),
      });
    });
    const motionPrompts = () => page.evaluate(() => (window as unknown as { motion: number }).motion);
    await startTrip(page);
    await expect(control(page, 'map.showDirection')).toBeVisible({ timeout: 20_000 });
    expect(await motionPrompts()).toBe(0);

    const box = (await canvas(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 3 + 60, { steps: 8 });
    await page.mouse.up();
    await expect(control(page, 'map.centre')).toBeVisible();

    await control(page, 'map.centre').click();
    await control(page, 'map.showDirection').click();
    await expect(control(page, 'map.hideDirection')).toBeVisible();
    expect(await motionPrompts()).toBe(1);
  });

  test('the camera follows the phases: walk to the stop, ride with the dot, frame the exit', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken at Pixel 5 only');
    test.slow();
    await shootPhases(page, context, testInfo, 'trip-map', async (colorScheme) => {
      await showStops(page);
      await expect(stopList(page).locator('[aria-current="step"]')).toBeInViewport();
      await evidence(page, testInfo, `trip-map-stops-${colorScheme}`);
      await passedFold(page).click();
      await expect(passedFold(page)).toHaveAttribute('aria-expanded', 'true');
      await evidence(page, testInfo, `trip-map-passed-${colorScheme}`);
    });
  });

  test.describe('on desktop (#139)', () => {
    test.use(DESKTOP);

    test('the sheet is a column beside the map, pulled up with its stops and no handle', async ({ page }) => {
      await startTrip(page);
      await expect(canvas(page)).toBeVisible();
      await expect(handle(page)).toHaveCount(0);
      await expect(stopList(page)).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const [sheet, map] = await Promise.all([exitSheet(page).boundingBox(), canvas(page).boundingBox()]);
      expect(sheet!.x + sheet!.width, 'the sheet ends where the map starts').toBeLessThanOrEqual(map!.x + 1);
      expect(sheet!.height).toBeCloseTo(900, -1);
      expect(map!.height).toBeCloseTo(900, -1);
      const scrolls = await exitSheet(page).evaluate((e) => getComputedStyle(e).overflowY);
      expect(scrolls).toBe('auto');
    });

    test('Tab from the rail reaches the sheet before the map beside it', async ({ page }) => {
      await startTrip(page);
      await expect(canvas(page)).toBeVisible();
      await page.getByRole('navigation').getByRole('link', { name: en['nav.settings'] }).focus();
      await page.keyboard.press('Tab');
      await expect(exitSheet(page).locator(':focus')).toHaveCount(1);
      const endFirst = await exitSheet(page)
        .getByRole('button', { name: en['trip.end'] })
        .evaluate((end) => !!(end.compareDocumentPosition(document.querySelector('.trip-view canvas')!) & Node.DOCUMENT_POSITION_FOLLOWING));
      expect(endFirst, 'End trip comes before the map in keyboard order').toBe(true);
    });

    test('the camera follows the phases beside the sheet', async ({ page, context }, testInfo) => {
      test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken once, in Chromium');
      test.slow();
      await shootPhases(page, context, testInfo, 'desktop-trip-map');
    });

    test('offline with no saved map, the list layout opens no modal map (#139)', async ({ page }) => {
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
      await startTrip(page);
      await expect(stopList(page)).toBeVisible();
      await expect(canvas(page)).toHaveCount(0);
      await expect(main(page).getByRole('button', { name: en['map.show'] })).toHaveCount(0);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  });
});

async function shootPhases(
  page: Page,
  context: BrowserContext,
  testInfo: TestInfo,
  name: string,
  after?: (colorScheme: 'light' | 'dark') => Promise<void>,
) {
  const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
  test.skip(!option || option.changes > 0, 'No direct bus from State Bank to Katipalla Kaikamba');
  const ids = rides(option)[0].stopIds;
  const quiet = quietStops(ids);
  test.skip(!quiet.length, 'Every stop on the ride is within the alert radius');

  const stops = new Map(net.stops.map((s) => [s.id, s]));
  const begin: ActiveTrip = { option, leg: 0, phase: 'toBoard', boarded: -1, passed: -1 };
  const board = stop(ids[0]);
  const walking = [-1, 0, 1]
    .flatMap((n) => [-1, 0, 1].map((e) => ({ lat: board.lat + n * 0.004, lon: board.lon + e * 0.004 })))
    .find((p) => advance(begin, p, stops) === begin);
  test.skip(!walking, 'Every spot a short walk from the boarding stop is on the route');

  const phases = [
    ['to-board', walking!, 'toBoard'],
    ['on-board', stop(quiet[quiet.length - 1].id), 'onBoard'],
    ['near-get-off', stop(ids[ids.length - 2]), 'nearGetOff'],
  ] as const;
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await context.setGeolocation({ latitude: walking!.lat, longitude: walking!.lon });
    await startTrip(page);
    for (const [phaseName, at, phase] of phases) {
      await context.setGeolocation({ latitude: at.lat, longitude: at.lon });
      await expect.poll(async () => (await saved(page)).phase).toBe(phase);
      await stillMap(main(page));
      await expect(main(page).getByText(en['attr.osm'])).toBeHidden({ timeout: 10_000 });
      await evidence(page, testInfo, `${name}-${phaseName}-${colorScheme}`);
    }
    await after?.(colorScheme);
  }
}

test('without WebGL the trip keeps its list layout and never loads the map (#78)', async ({ page, context }, testInfo) => {
  await noWebGL(page);
  const mapRequests: string[] = [];
  context.on('request', (r) => {
    if (MAP_FILES.test(r.url())) mapRequests.push(r.url());
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await startTrip(page);
    await expect(stopList(page)).toBeVisible();
    await expect(handle(page)).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: en['map.show'] })).toHaveCount(0);
    await expect(main(page).getByText(en['map.unsupported'])).toBeVisible();
    if (testInfo.project.name === 'android-chromium') {
      await evidence(page, testInfo, `trip-list-${colorScheme}`);
    }
  }
  await serviceWorkerReady(page);
  expect(mapRequests).toEqual([]);
});

test.describe('desktop without WebGL (#139)', () => {
  test.use(DESKTOP);

  test('the trip keeps its list layout, light and dark', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken once, in Chromium');
    await noWebGL(page);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await startTrip(page);
      await expect(stopList(page)).toBeVisible();
      await expect(handle(page)).toHaveCount(0);
      await expect(main(page).getByText(en['map.unsupported'])).toBeVisible();
      await evidence(page, testInfo, `desktop-trip-list-${colorScheme}`);
    }
  });
});
