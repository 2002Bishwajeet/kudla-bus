import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { haversine } from '../src/routing/geo';
import { plan } from '../src/routing/plan';
import { ALERT_METRES, rides } from '../src/trip';
import type { Network } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');
const fill = (key: string, vars: Record<string, string | number>) =>
  en[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
const stop = (id: string) => net.stops.find((s) => s.id === id)!;
const coords = (id: string) => ({ latitude: stop(id).lat, longitude: stop(id).lon });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:trip')!));

const STATE_BANK = 'state-bank';
const KAIKAMBA = 'katipalla-kaikamba';

test.use({ permissions: ['geolocation', 'notifications'], geolocation: coords(STATE_BANK) });

test('a trip started far from the route waits for boarding: nothing passed, no alert (#77)', async ({ page, context }, testInfo) => {
  const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
  const ride = rides(option)[0];
  await context.setGeolocation({ latitude: stop(ride.alightStopId).lat + 0.05, longitude: stop(ride.alightStopId).lon });

  await page.goto(`./#/plan?to=stop:${KAIKAMBA}&from=stop:${STATE_BANK}`);
  await page.getByRole('main').getByRole('article').first().getByRole('button', { name: en['trip.start'] }).click();
  await expect(page).toHaveURL(/#\/trip$/);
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

  await page.goto(`./#/plan?to=stop:${KAIKAMBA}&from=stop:${STATE_BANK}`);
  await page.getByRole('main').getByRole('article').first().getByRole('button', { name: en['trip.start'] }).click();
  await expect(page).toHaveURL(/#\/trip$/);

  await expect(page.getByText(fill('trip.stopsLeft', { n: last - seg! }), { exact: true })).toBeVisible();
  expect(await saved(page)).toMatchObject({ phase: 'onBoard', boarded: 0, passed: seg });
  await expect(page.getByText(en['trip.passed'], { exact: true })).toHaveCount(seg! + 1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the get-off alert fires one stop before the exit, and only once', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'android-chromium', 'Notifications and vibration are spied on in Chromium');
  const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
  test.skip(!option || option.changes > 0, 'No direct bus from State Bank to Katipalla Kaikamba');

  const ids = rides(option)[0].stopIds;
  const beforeExit = ids[ids.length - 2];
  const unique = (id: string, i: number) => ids.every((o, j) => j === i || haversine(stop(o), stop(id)) > 0);
  const quiet = ids
    .slice(0, -2)
    .map((id, i) => ({ id, left: ids.length - 1 - i, unique: unique(id, i) }))
    .filter((s) => s.unique && [beforeExit, KAIKAMBA].every((o) => haversine(stop(s.id), stop(o)) > ALERT_METRES));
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
