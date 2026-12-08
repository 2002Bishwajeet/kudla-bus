import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { haversine } from '../src/routing/geo';
import { plan } from '../src/routing/plan';
import { advance, ALERT_METRES, rides, type ActiveTrip } from '../src/trip';
import type { Network } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');
const fill = (key: string, vars: Record<string, string | number>) =>
  en[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
const stop = (id: string) => net.stops.find((s) => s.id === id)!;
const coords = (id: string) => ({ latitude: stop(id).lat, longitude: stop(id).lon });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:trip')!));
const main = (page: Page) => page.getByRole('main');
const handle = (page: Page) => page.getByRole('button', { name: en['sheet.handle'] });
const stopList = (page: Page) => page.getByRole('region', { name: en['trip.progress'] });

async function startTrip(page: Page) {
  await page.goto(`./#/plan?to=stop:${KAIKAMBA}&from=stop:${STATE_BANK}`);
  await main(page).getByRole('article').first().getByRole('button', { name: en['trip.start'] }).click();
  await expect(page).toHaveURL(/#\/trip$/);
}

/** Stops on the ride where the bus is clear of the get-off alert, each at its own spot. */
function quietStops(ids: string[]) {
  const unique = (id: string, i: number) => ids.every((o, j) => j === i || haversine(stop(o), stop(id)) > 0);
  return ids
    .slice(0, -2)
    .map((id, i) => ({ id, left: ids.length - 1 - i, unique: unique(id, i) }))
    .filter((s) => s.unique && ids.slice(-2).every((o) => haversine(stop(s.id), stop(o)) > ALERT_METRES));
}

/** The stop list is in the sheet's pulled-up part on the map, and always shown in the list layout. */
async function showStops(page: Page) {
  if (await handle(page).isVisible()) await handle(page).click();
  await expect(stopList(page)).toBeVisible();
}

const STATE_BANK = 'state-bank';
const KAIKAMBA = 'katipalla-kaikamba';
const MAP_FILES = /\/assets\/(map|maplibre-gl-worker)-|\/map\/style-/;

test.use({ permissions: ['geolocation', 'notifications'], geolocation: coords(STATE_BANK) });

test('a trip started far from the route waits for boarding: nothing passed, no alert (#77)', async ({ page, context }, testInfo) => {
  const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
  const ride = rides(option)[0];
  await context.setGeolocation({ latitude: stop(ride.alightStopId).lat + 0.05, longitude: stop(ride.alightStopId).lon });

  await startTrip(page);
  const number = net.routes.find((r) => r.id === ride.routeId)!.number;
  await expect(page.getByText(fill('trip.toBoard', { stop: stop(ride.boardStopId).name.en, route: number }))).toBeVisible();
  await expect(page.getByText(new RegExp(fill('trip.fromRoute', { distance: '.+' })))).toBeVisible();

  await expect(page.getByText(en['trip.passed'], { exact: true })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await saved(page)).toMatchObject({ phase: 'toBoard', passed: -1 });

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: testInfo.outputPath(`trip-far-${colorScheme}.png`), fullPage: true });
  }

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

  await expect(page.getByText(fill('trip.stopsLeft', { n: last - seg! }), { exact: true })).toBeVisible();
  expect(await saved(page)).toMatchObject({ phase: 'onBoard', boarded: 0, passed: seg });
  await showStops(page);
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

  await page.goto(`./#/plan?to=stop:${KAIKAMBA}&from=stop:${STATE_BANK}`);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.getByRole('main').getByRole('article').first().getByRole('button', { name: en['trip.start'] }).click();
  await expect(page).toHaveURL(/#\/trip$/);
  const exit = page.getByRole('heading', { level: 2, name: fill('plan.getOff', { stop: stop(KAIKAMBA).name.en }) });
  await expect(exit).toBeVisible();
  await expect(page.getByText(en['trip.keepOpen'])).toBeVisible();

  for (const s of [quiet[0], quiet[quiet.length - 1]]) {
    await context.setGeolocation(coords(s.id));
    await expect(page.getByText(fill('trip.stopsLeft', { n: s.left }), { exact: true })).toBeVisible();
    expect(await alerts()).toEqual([]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  expect(await saved(page)).toMatchObject({ phase: 'onBoard' });

  await context.setGeolocation(coords(beforeExit));
  await expect(page.getByRole('alert')).toContainText(en.getOffSoon);
  await expect.poll(alerts).toEqual([
    ['vibrate', [200, 100, 200]],
    ['notify', en.getOffSoon, 'get-off'],
  ]);

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: testInfo.outputPath(`trip-${colorScheme}.png`), fullPage: true });
  }

  await context.setGeolocation(coords(KAIKAMBA));
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await alerts()).toHaveLength(2);

  await page.reload();
  await expect(exit).toBeVisible();
  await expect(page.getByText(fill('trip.stopsLeft', { n: 0 }), { exact: true })).toBeVisible();
  expect(await alerts()).toEqual([]);

  await page.getByRole('button', { name: en['trip.end'] }).click();
  await expect(page).toHaveURL(/#\/plan\?/);
  expect(await page.evaluate(() => localStorage.getItem('mb:v1:trip'))).toBe('null');
});

test.describe('map first (#78)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'The WebGL2 map is checked in Chromium');

  const exitSheet = (page: Page) => page.getByRole('region', { name: fill('plan.getOff', { stop: stop(KAIKAMBA).name.en }) });
  const canvas = (page: Page) => main(page).locator('canvas');
  const control = (page: Page, key: string) => main(page).getByRole('button', { name: en[key], exact: true });

  async function stillMap(page: Page) {
    await expect(main(page).getByText(en['state.loading'])).toHaveCount(0, { timeout: 20_000 });
    let last: Buffer = Buffer.alloc(0);
    await expect
      .poll(
        async () => {
          const next = await canvas(page).screenshot();
          const same = next.equals(last);
          last = next;
          return same;
        },
        { timeout: 20_000 },
      )
      .toBe(true);
  }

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
      for (const [name, at, phase] of phases) {
        await context.setGeolocation({ latitude: at.lat, longitude: at.lon });
        await expect.poll(async () => (await saved(page)).phase).toBe(phase);
        await stillMap(page);
        await page.screenshot({ path: testInfo.outputPath(`trip-map-${name}-${colorScheme}.png`), fullPage: true });
      }
      await showStops(page);
      await page.screenshot({ path: testInfo.outputPath(`trip-map-stops-${colorScheme}.png`), fullPage: true });
    }
  });
});

test('without WebGL the trip keeps its list layout and never loads the map (#78)', async ({ page, context }, testInfo) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
      return String(args[0]).startsWith('webgl') ? null : getContext.apply(this, args);
    } as typeof getContext;
  });
  const mapRequests: string[] = [];
  context.on('request', (r) => {
    if (MAP_FILES.test(r.url())) mapRequests.push(r.url());
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await startTrip(page);
    await expect(stopList(page)).toBeVisible();
    await expect(handle(page)).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: en['map.show'] })).toBeVisible();
    if (testInfo.project.name === 'android-chromium') {
      await page.screenshot({ path: testInfo.outputPath(`trip-list-${colorScheme}.png`), fullPage: true });
    }
  }
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  expect(mapRequests).toEqual([]);
});
