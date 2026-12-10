import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { haversine } from '../src/routing/geo';
import { plan } from '../src/routing/plan';
import { advance, ALERT_METRES, rides, type ActiveTrip } from '../src/trip';
import type { Network } from '../src/types';

export const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
export const en = read<Record<string, string>>('src/i18n/en.json');
export const net = read<Network>('public/data/network.json');
export const fill = (key: string, vars: Record<string, string | number>) =>
  en[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
export const prefix = (key: string) => new RegExp('^' + en[key].split('{')[0]);
export const plate = (number: string) => fill('route.plate', { number });
export const plateUnconfirmed = (number: string) => fill('route.plateUnconfirmed', { number });
export const anyPlate = (number: string) => new RegExp(`^(${plate(number)}|${plateUnconfirmed(number)})$`);
export const stop = (id: string) => net.stops.find((s) => s.id === id)!;
export const coords = (id: string) => ({ latitude: stop(id).lat, longitude: stop(id).lon });
export const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:trip')!));
export const stopName = (id: string) => stop(id).name.en;

export const STATE_BANK_BUS_STAND = { latitude: 12.86317, longitude: 74.83735 };
export const NEAR_BUS_STAND = { latitude: 12.8622, longitude: 74.83735 };
export const BENGALURU = { latitude: 12.9716, longitude: 77.5946 };
export const STATE_BANK = 'state-bank';
export const KAIKAMBA = 'katipalla-kaikamba';
export const planUrl = (from: string, to: string) => `./#/plan?to=stop:${to}&from=stop:${from}`;

export const DESKTOP = { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 };

export function noWebGL(page: Page) {
  return page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
      return String(args[0]).startsWith('webgl') ? null : getContext.apply(this, args);
    } as typeof getContext;
  });
}

export const HERE = { latitude: 12.88123, longitude: 74.84321 };
export const gapRoute = net.routes.find((r) => r.missing?.some((m) => m.after >= 0))!;
export const gapName = () => gapRoute.missing!.find((m) => m.after >= 0)!.names[0];
export const gapRow = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('list', { name: en['route.stops'] })
    .getByRole('listitem')
    .filter({ hasText: gapName() })
    .filter({ hasText: en['route.unlocated'] })
    .first();
export const imHere = (page: Page) => gapRow(page).getByRole('button', { name: `${en['here.button']}: ${gapName()}`, exact: true });

export const busList = (scope: Locator) =>
  scope.getByRole('list', { name: new RegExp(`^(${en['nearby.routesAt'].split('{')[0]}|${en['nearby.toward'].split('{')[0]})`) }).first();

export const cards = (page: Page) => page.getByRole('main').getByRole('article');
export const listPane = (page: Page) => page.locator('.pane-list');
export const detailPane = (page: Page) => page.locator('.pane-detail');
export const stopCardLink = (scope: Locator) =>
  scope.getByRole('link').filter({ has: scope.page().getByRole('heading', { level: 2 }) }).first();
export const cardStopId = async (card: Locator) =>
  new URLSearchParams((await card.getAttribute('href'))!.split('?')[1]).get('stop')!;
export const searchDialog = (page: Page) => page.getByRole('dialog', { name: en['search.hint'] });
export const fixStrings = read<{ en: Record<string, string> }>('src/i18n/fix.json').en;
export const fixSheet = (page: Page, id: string) => page.getByRole('dialog', { name: `${en['fix.button']}: ${stopName(id)}` });
export const planEnd = (page: Page, key: 'plan.from' | 'plan.to') =>
  page.getByRole('button', { name: new RegExp(`^${en[key]}`) });

export async function chooseStop(page: Page, id: string) {
  await searchDialog(page).getByRole('searchbox', { name: en['search.hint'] }).fill(stopName(id));
  await searchDialog(page)
    .getByRole('region', { name: en['search.stops'] })
    .getByRole('button')
    .filter({ hasText: stopName(id) })
    .first()
    .click();
}

export async function pickStop(page: Page, key: 'plan.from' | 'plan.to', id: string) {
  await planEnd(page, key).click();
  await chooseStop(page, id);
}

/** Geolocation that always fails with `code` (1 denied, 2 unavailable); `geoErrors` counts the failures. */
export async function failGeolocation(page: Page, code: 1 | 2) {
  await page.addInitScript((code) => {
    const errors = { n: 0 };
    Object.assign(window, { geoErrors: errors });
    const fail = (_ok: unknown, err?: (e: { code: number; message: string }) => void) => {
      setTimeout(() => {
        err?.({ code, message: code === 1 ? 'User denied Geolocation' : 'Position unavailable' });
        errors.n++;
      });
      return 1;
    };
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { watchPosition: fail, getCurrentPosition: fail, clearWatch() {} },
    });
  }, code);
}

export async function evidence(page: Page, testInfo: TestInfo, name: string) {
  const scrollTo = (end: boolean) =>
    page.evaluate((end) => window.scrollTo({ top: end ? document.documentElement.scrollHeight : 0, behavior: 'instant' }), end);
  const take = (file: string) => page.screenshot({ path: testInfo.outputPath(`${file}.png`), animations: 'disabled' });

  await scrollTo(false);
  await take(name);
  if (await page.getByRole('dialog').count()) return;
  const taller = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);
  if (!taller) return;
  await scrollTo(true);
  await take(`${name}-end`);
  await scrollTo(false);
}

export async function bothSchemes(page: Page, prepare: (() => Promise<unknown>) | undefined, shoot: (colorScheme: 'light' | 'dark') => Promise<unknown>) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await prepare?.();
    await shoot(colorScheme);
  }
}

export const shootBoth = (page: Page, testInfo: TestInfo, name: string, prepare: () => Promise<void>) =>
  bothSchemes(page, prepare, (colorScheme) =>
    page.screenshot({ path: testInfo.outputPath(`${name}-${colorScheme}.png`), animations: 'disabled' }),
  );

export const shootGapRow = (page: Page, testInfo: TestInfo, name: string) =>
  shootBoth(page, testInfo, name, () => gapRow(page).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' })));

export const evidenceBoth = (page: Page, testInfo: TestInfo, name: string, prepare?: () => Promise<void>) =>
  bothSchemes(page, prepare, (colorScheme) => evidence(page, testInfo, `${name}-${colorScheme}`));

export const geoErrors = (page: Page) => page.evaluate(() => (window as unknown as { geoErrors: { n: number } }).geoErrors.n);

export const settle = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100))));

export const serviceWorkerReady = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => true));

export async function controlledByServiceWorker(page: Page) {
  await serviceWorkerReady(page);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Waits for the map in `scope` to load and its canvas to stop changing: tiles drawn, camera at rest. CSS animations (the breathing ring) are frozen for the comparison. */
export async function stillMap(scope: Locator) {
  await expect(scope.getByText(en['state.loading'])).toHaveCount(0, { timeout: 20_000 });
  let last: Buffer = Buffer.alloc(0);
  await expect
    .poll(
      async () => {
        const next = await scope.locator('canvas').screenshot({ animations: 'disabled' });
        const same = next.equals(last);
        last = next;
        return same;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

/** Screenshots the map in `main` in light and dark, each once the map is redrawn in that scheme and at rest. */
export async function shootSchemes(page: Page, testInfo: TestInfo, name: string) {
  await stillMap(page.getByRole('main'));
  for (const colorScheme of ['light', 'dark'] as const) {
    const drawn = await page.getByRole('main').locator('canvas').elementHandle();
    const dark = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
    await page.emulateMedia({ colorScheme });
    if (dark !== (colorScheme === 'dark')) await expect.poll(() => drawn!.evaluate((c) => c.isConnected)).toBe(false);
    await stillMap(page.getByRole('main'));
    await evidence(page, testInfo, `${name}-${colorScheme}`);
  }
}

export async function startTrip(page: Page) {
  await page.goto(planUrl(STATE_BANK, KAIKAMBA));
  await expect(cards(page).first()).toBeVisible();
  if (await page.locator('.pane-list').count()) await cards(page).first().getByRole('link').first().click();
  await page.getByRole('main').getByRole('button', { name: en['trip.start'] }).first().click();
  await expect(page).toHaveURL(/#\/trip$/);
}

/** Stops on the ride where the bus is clear of the get-off alert, each at its own spot. */
export function quietStops(ids: string[]) {
  const unique = (id: string, i: number) => ids.every((o, j) => j === i || haversine(stop(o), stop(id)) > 0);
  return ids
    .slice(0, -2)
    .map((id, i) => ({ id, passed: i, left: ids.length - 1 - i, unique: unique(id, i) }))
    .filter((s) => s.unique && ids.slice(-2).every((o) => haversine(stop(s.id), stop(o)) > ALERT_METRES));
}

export function directRide() {
  const [option] = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA });
  test.skip(!option || option.changes > 0, 'No direct bus from State Bank to Katipalla Kaikamba');
  const ids = rides(option)[0].stopIds;
  const quiet = quietStops(ids);
  test.skip(!quiet.length, 'Every stop on the ride is within the alert radius');
  return { option, ids, quiet };
}

export function ridePhases() {
  const { option, ids, quiet } = directRide();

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
  return { walking: walking!, phases };
}

export async function shootPhases(
  page: Page,
  context: BrowserContext,
  testInfo: TestInfo,
  name: string,
  after?: (colorScheme: 'light' | 'dark') => Promise<void>,
) {
  const { walking, phases } = ridePhases();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await context.setGeolocation({ latitude: walking.lat, longitude: walking.lon });
    await startTrip(page);
    for (const [phaseName, at, phase] of phases) {
      await context.setGeolocation({ latitude: at.lat, longitude: at.lon });
      await expect.poll(async () => (await saved(page)).phase).toBe(phase);
      await stillMap(page.getByRole('main'));
      await expect(page.getByRole('main').getByText(en['attr.osm'])).toBeHidden({ timeout: 10_000 });
      await evidence(page, testInfo, `${name}-${phaseName}-${colorScheme}`);
    }
    await after?.(colorScheme);
  }
}

export const REPORTS_ORIGIN = 'https://reports.test';
export const answerReports = (context: BrowserContext, status: number) =>
  context.route(`${REPORTS_ORIGIN}/**`, (r) =>
    r.request().method() === 'OPTIONS'
      ? r.fulfill({
          status: 204,
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' },
        })
      : r.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, body: '' }),
  );
export const queuedReports = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:reports') || '[]').map((q: { report: unknown }) => q.report));

export async function openFixSheet(page: Page) {
  await page.goto('./');
  const card = page.getByRole('main').locator('.stop-card').filter({ hasText: stopName(STATE_BANK) });
  await card.getByRole('button', { name: en['fix.button'], exact: true }).click();
  return fixSheet(page, STATE_BANK);
}

export async function openFixMap(page: Page) {
  await fixSheet(page, STATE_BANK).getByRole('button', { name: fixStrings['fix.map'] }).click();
  const pick = page.getByRole('dialog', { name: fixStrings['fix.map'] });
  await expect(pick.getByRole('heading', { name: fixStrings['fix.map'] })).toBeVisible();
  return pick;
}

export async function awaitFix(sheet: Locator, context: BrowserContext) {
  // A watchPosition started while Nearby's watch runs gets no fix until the position changes, and the sheet's
  // watch can start after a single nudge (seen in WebKit), so nudge until it reports.
  let nudge = 0;
  await expect(async () => {
    nudge++;
    await context.setGeolocation({ ...STATE_BANK_BUS_STAND, latitude: STATE_BANK_BUS_STAND.latitude + 0.00001 * (nudge % 2 ? 1 : 2), accuracy: 12 });
    await expect(sheet.getByRole('status')).toHaveText(fill('here.found', { m: 12 }), { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

export async function markHere(page: Page, context: BrowserContext) {
  const sheet = await openFixSheet(page);
  await sheet.getByRole('button', { name: fixStrings['fix.here'], exact: true }).click();
  await awaitFix(sheet, context);
  return sheet;
}
