import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { plan, type TripOption } from '../src/routing/plan';
import type { Network } from '../src/types';

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');
const fill = (key: string, vars: Record<string, string | number>) =>
  en[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
const stopName = (id: string) => net.stops.find((s) => s.id === id)!.name.en;

const BUS_STAND = { latitude: 12.86317, longitude: 74.83735 };
const NEAR_BUS_STAND = { latitude: 12.8622, longitude: 74.83735 };
const STATE_BANK = 'state-bank';
const KAIKAMBA = 'katipalla-kaikamba';

const planUrl = (from: string, to: string) => `./#/plan?to=stop:${to}&from=stop:${from}`;
const cards = (page: Page) => page.getByRole('main').getByRole('article');

function findPair(wanted: (options: TripOption[]) => boolean) {
  for (const a of net.stops)
    for (const b of net.stops) {
      if (a.id === b.id) continue;
      const options = plan(net, { stopId: a.id }, { stopId: b.id });
      if (wanted(options)) return { from: a.id, to: b.id, options };
    }
  return undefined;
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name !== 'android-chromium') return;
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
}

test('State Bank to Katipalla Kaikamba shows a direct 37A first', async ({ page }, testInfo) => {
  const route = net.routes.find((r) => r.number === '37A');
  test.skip(!route, 'The data has no 37A');
  const fare = net.fares.find((f) => f.operator === route!.operator)!;
  const count = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA }).length;

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(planUrl(STATE_BANK, KAIKAMBA));
    await expect(cards(page)).toHaveCount(count);

    const first = cards(page).first();
    await expect(first.locator('a.plate-link')).toHaveCount(1);
    const plate = fill('route.plate', { number: '37A' });
    await expect(first.getByRole('link', { name: plate, exact: true })).toHaveAttribute('href', `#/route/${route!.id}`);
    await expect(first).toContainText(en['plan.changes.0']);
    await expect(first).toContainText(fill('plan.board', { stop: stopName(STATE_BANK) }));
    await expect(first).toContainText(fill('plan.getOff', { stop: stopName(KAIKAMBA) }));
    await expect(first).toContainText(fill('fareFrom', { inr: fare.minimumInr }));
    if (fare.studentDiscountPct) {
      await expect(first).toContainText(fill(fare.studentNote || 'studentOff', { pct: fare.studentDiscountPct }));
    }
    await expect(first.getByRole('heading', { level: 3 })).toHaveText(/\d/);
    await expect(page.getByRole('main')).toContainText(en['plan.estimates']);
    await shot(page, testInfo, `plan-${colorScheme}`);
  }
});

test('a pair on different routes shows a one-change card naming the change stop', async ({ page }, testInfo) => {
  const pair = findPair((options) => options[0]?.changes === 1);
  test.skip(!pair, 'Every pair of stops is direct or unconnected');
  const [change] = pair!.options[0].legs.flatMap((l) => (l.kind === 'ride' ? [l.alightStopId] : []));

  await page.goto(planUrl(pair!.from, pair!.to));
  const first = cards(page).first();
  await expect(first).toContainText(en['plan.changes.1']);
  await expect(first).toContainText(fill('plan.changeAt', { stop: stopName(change) }));
  await expect(first.locator('a.plate-link')).toHaveCount(2);
  await shot(page, testInfo, 'plan-one-change-light');
});

test('a destination a short walk away shows a Walk card first: no plate, no fare, no Start trip', async ({ page }, testInfo) => {
  const pair = findPair((options) => !!options[0]?.legs.every((l) => l.kind === 'walk'));
  test.skip(!pair, 'No two stops are within walking distance');
  const buses = pair!.options.length - 1;

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(planUrl(pair!.from, pair!.to));
    await expect(cards(page)).toHaveCount(pair!.options.length);

    const first = cards(page).first();
    await expect(first).toContainText(en['plan.walk']);
    await expect(first.getByRole('heading', { level: 3 })).toHaveText(/\d/);
    await expect(first.getByRole('link')).toHaveCount(0);
    await expect(first).not.toContainText('₹');
    await expect(first.getByRole('button', { name: en['trip.start'] })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: en['trip.start'] })).toHaveCount(buses);
    await shot(page, testInfo, `plan-walk-${colorScheme}`);
  }
});

test('no bus within 2 changes says so and offers another destination', async ({ page }, testInfo) => {
  const pair = findPair((options) => options.length === 0);
  test.skip(!pair, 'Every pair of stops connects within 2 changes');

  await page.goto(planUrl(pair!.from, pair!.to));
  await expect(page.getByText(en['state.noRoute'])).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await shot(page, testInfo, 'plan-empty-light');

  await page.getByRole('button', { name: en['plan.changeTo'] }).click();
  await expect(page.getByRole('searchbox', { name: en['search.hint'] })).toBeFocused();
});

test.describe('from my location', () => {
  test.use({ geolocation: BUS_STAND, permissions: ['geolocation'] });

  test('the destination is remembered, pinned and swapped with my location', async ({ page }) => {
    await page.goto(`./#/plan?to=stop:${KAIKAMBA}`);
    const fromField = page.getByRole('button', { name: new RegExp(`^${en['plan.from']}`) });
    const toField = page.getByRole('button', { name: new RegExp(`^${en['plan.to']}`) });
    await expect(fromField).toContainText(en['plan.here']);
    await expect(toField).toContainText(stopName(KAIKAMBA));
    await expect(cards(page).first()).toBeVisible();

    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:recents') || '[]')))
      .toContainEqual({ kind: 'stop', id: KAIKAMBA, label: stopName(KAIKAMBA) });

    const pin = page.getByRole('button', { name: fill('nearby.pin', { name: stopName(KAIKAMBA) }) });
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('mb:v1:pinned'))).toContain(KAIKAMBA);

    await page.getByRole('button', { name: en['plan.swap'] }).click();
    await expect(page).toHaveURL(new RegExp(`#/plan\\?from=stop:${KAIKAMBA}$`));
    await expect(fromField).toContainText(stopName(KAIKAMBA));
    await expect(toField).toContainText(en['plan.whereTo']);
    await expect(toField).not.toContainText(en['plan.here']);
    await expect(page.getByText(en['plan.pickTo'])).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
  });

  test('with only From chosen, the destination is never my location', async ({ page }) => {
    await page.goto(`./#/plan?from=stop:${STATE_BANK}`);
    const toField = page.getByRole('button', { name: new RegExp(`^${en['plan.to']}`) });
    await expect(page.getByText(en['plan.pickTo'])).toBeVisible();
    await expect(toField).toContainText(en['plan.whereTo']);
    await expect(toField).not.toContainText(en['plan.here']);
    await expect(cards(page)).toHaveCount(0);

    await toField.click();
    await expect(page.getByRole('searchbox', { name: en['search.hint'] })).toBeFocused();
    await expect(page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${en['plan.here']}`) })).toHaveCount(0);
  });

  test('choosing my location for From keeps the destination', async ({ page }) => {
    await page.goto(planUrl(STATE_BANK, KAIKAMBA));
    const fromField = page.getByRole('button', { name: new RegExp(`^${en['plan.from']}`) });
    await fromField.click();
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${en['plan.here']}`) }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}$`));
    await expect(fromField).toContainText(en['plan.here']);
    await expect(page.getByRole('button', { name: new RegExp(`^${en['plan.to']}`) })).toContainText(stopName(KAIKAMBA));
    await expect(cards(page).first()).toBeVisible();
  });

  test('a stop picked in search becomes the destination', async ({ page }) => {
    await page.goto('./#/plan');
    await expect(page.getByText(en['plan.pickTo'])).toBeVisible();
    await page.getByRole('button', { name: new RegExp(`^${en['plan.to']}`) }).click();
    await page.getByRole('searchbox', { name: en['search.hint'] }).fill('kaikamba');
    await page.getByRole('region', { name: en['search.stops'] }).getByRole('button').first().click();
    await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}$`));
    await expect(cards(page).first()).toBeVisible();
  });

  test('a stop picked in search for From keeps the destination', async ({ page }) => {
    await page.goto(`./#/plan?to=stop:${KAIKAMBA}`);
    const fromField = page.getByRole('button', { name: new RegExp(`^${en['plan.from']}`) });
    await fromField.click();
    await page.getByRole('searchbox', { name: en['search.hint'] }).fill(stopName(STATE_BANK));
    const stops = page.getByRole('region', { name: en['search.stops'] });
    await stops.getByRole('button').filter({ hasText: stopName(STATE_BANK) }).first().click();
    await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}&from=stop:${STATE_BANK}$`));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(fromField).toContainText(stopName(STATE_BANK));
    await expect(page.getByRole('button', { name: new RegExp(`^${en['plan.to']}`) })).toContainText(stopName(KAIKAMBA));
    await expect(cards(page).first()).toBeVisible();
  });
});

test.describe('a short walk from my location', () => {
  test.use({ geolocation: NEAR_BUS_STAND, permissions: ['geolocation'] });

  test('the walk to the first stop links to walking directions', async ({ page }) => {
    await page.goto(`./#/plan?to=stop:${KAIKAMBA}`);
    const directions = cards(page).first().getByRole('link', { name: new RegExp(`^${en['maps.directions']}: `) });
    await expect(directions).toHaveAttribute(
      'href',
      /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?\d+\.\d{6},-?\d+\.\d{6}&travelmode=walking$/,
    );
    await expect(directions).toHaveAttribute('target', '_blank');
    await expect(directions).toHaveAttribute('rel', 'noopener');
  });
});
