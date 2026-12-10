import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mapsLink } from '../src/maps-link';
import { plan, type TripOption } from '../src/routing/plan';
import { evidence, NEAR_BUS_STAND, STATE_BANK_BUS_STAND, cards, DESKTOP, en, fill, KAIKAMBA, net, pickStop, planEnd, planUrl, plate, STATE_BANK, stillMap, stopName, answerReports } from './helpers';

test.beforeEach(({ context }) => answerReports(context, 503));

function findPair(wanted: (options: TripOption[]) => boolean) {
  for (const a of net.stops)
    for (const b of net.stops) {
      if (a.id === b.id) continue;
      const options = plan(net, { stopId: a.id }, { stopId: b.id });
      if (wanted(options)) return { from: a.id, to: b.id, options };
    }
  return undefined;
}

const stopById = (id: string) => net.stops.find((s) => s.id === id)!;
const walkPair = () => findPair((options) => !!options[0]?.legs.every((l) => l.kind === 'walk'));

async function shot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name !== 'android-chromium') return;
  await evidence(page, testInfo, name);
}

test('State Bank to Katipalla Kaikamba shows a direct 45C first', async ({ page }, testInfo) => {
  const route = net.routes.find((r) => r.number === '45C');
  test.skip(!route, 'The data has no 45C');
  const fare = net.fares.find((f) => f.operator === route!.operator)!;
  const count = plan(net, { stopId: STATE_BANK }, { stopId: KAIKAMBA }).length;
  await page.setViewportSize({ width: 390, height: 720 });
  // The one-time iOS home-screen banner (offline.spec.ts) sits above the plan until "Got it".
  await page.addInitScript(() => localStorage.setItem('mb:v1:iosBanner', 'true'));

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(planUrl(STATE_BANK, KAIKAMBA));
    await expect(cards(page)).toHaveCount(count);

    const first = cards(page).first();
    await expect(first.locator('a.plate-link')).toHaveCount(1);
    await expect(first.getByRole('link', { name: plate('45C'), exact: true })).toHaveAttribute('href', `#/route/${route!.id}`);
    await expect(first).toContainText(en['plan.changes.0']);
    await expect(first).toContainText(fill('plan.board', { stop: stopName(STATE_BANK) }));
    await expect(first).toContainText(fill('plan.getOff', { stop: stopName(KAIKAMBA) }));
    await expect(first).toContainText(fill('fareFrom', { inr: fare.minimumInr }));
    if (fare.studentDiscountPct) {
      await expect(first).toContainText(fill(fare.studentNote || 'studentOff', { pct: fare.studentDiscountPct }));
    }
    await expect(first.getByRole('heading', { level: 3 })).toHaveText(/\d/);
    await expect(first).toContainText(en['plan.estimate']);
    await expect(first).toContainText(en['plan.alertNote']);
    await expect(page.getByRole('main')).not.toContainText('Unknown');

    const getOff = (await first.getByText(fill('plan.getOff', { stop: stopName(KAIKAMBA) })).boundingBox())!;
    const nav = (await page.getByRole('navigation').boundingBox())!;
    expect(getOff.y + getOff.height).toBeLessThanOrEqual(nav.y);
    await expect(first.getByRole('button', { name: en['trip.start'] })).toBeVisible();
    const showMap = (await first.getByRole('button', { name: en['map.show'] }).boundingBox())!;
    const wrongBus = (await first.getByRole('button', { name: en['report.wrongBus'] }).boundingBox())!;
    expect(wrongBus.y).toBeCloseTo(showMap.y, 0);
    expect(wrongBus.x).toBeGreaterThan(showMap.x + showMap.width);
    await shot(page, testInfo, `plan-${colorScheme}`);
  }

  const [from, to] = [stopName(STATE_BANK), stopName(KAIKAMBA)];
  const card = cards(page).first();
  await expect(card.getByRole('link', { name: en['report.wrongBus'] })).toHaveCount(0);
  await card.getByRole('button', { name: en['report.wrongBus'] }).click();
  await card.getByRole('textbox', { name: en['report.what'] }).fill('It turned off before Kaikamba.');
  await card.getByRole('button', { name: en['report.send'], exact: true }).click();
  await expect(page.getByText(en['report.queued'])).toBeVisible();
  const [queued] = await page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:reports') || '[]'));
  expect(queued.report).toMatchObject({
    kind: 'problem',
    route: route!.id,
    text: `It turned off before Kaikamba.\n\nWrong bus: 45C from ${from} to ${to}\nData version: ${net.version}`,
  });

  await expect(page.getByRole('main').getByText(en['notice.data'])).toBeVisible();
});

test('a pair on different routes shows a one-change card naming the change stop', async ({ page }, testInfo) => {
  const pair = findPair((options) => options[0]?.changes === 1);
  test.skip(!pair, 'Every pair of stops is direct or unconnected');
  const [change] = pair!.options[0].legs.flatMap((l) => (l.kind === 'ride' ? [l.alightStopId] : []));

  const fare = net.fares.find((f) => f.operator === 'private')!;

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(planUrl(pair!.from, pair!.to));
    const first = cards(page).first();
    await expect(first).toContainText(en['plan.changes.1']);
    await expect(first).toContainText(fill('plan.changeAt', { stop: stopName(change) }));
    await expect(first.locator('a.plate-link')).toHaveCount(2);
    const student = first.getByText(fill(fare.studentNote || 'studentOff', { pct: fare.studentDiscountPct ?? 0 }));
    expect(await student.count()).toBeLessThanOrEqual(1);
    await expect(page.getByRole('main')).not.toContainText('Unknown');
    await shot(page, testInfo, `plan-one-change-${colorScheme}`);
  }
});

test('a destination a short walk away shows a Walk card first, with walking directions and the map', async ({ page, browserName }, testInfo) => {
  const pair = walkPair();
  test.skip(!pair, 'No two stops are within walking distance');
  const buses = pair!.options.length - 1;

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(planUrl(pair!.from, pair!.to));
    await expect(cards(page)).toHaveCount(pair!.options.length);

    const first = cards(page).first();
    await expect(first).toContainText(en['plan.walk']);
    await expect(first).toContainText(fill('plan.walkTo', { stop: stopName(pair!.to) }));
    await expect(first.getByRole('heading', { level: 3 })).toHaveText(/\d/);
    await expect(first.locator('a.plate-link')).toHaveCount(0);
    await expect(first).not.toContainText('₹');
    await expect(first.getByRole('button', { name: en['trip.start'] })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: en['trip.start'] })).toHaveCount(buses);

    const directions = first.getByRole('link', { name: en['plan.walkDirections'] });
    await expect(directions).toHaveAttribute('href', mapsLink(stopById(pair!.to), 'directions', stopById(pair!.from))!);
    await expect(directions).toHaveAttribute('target', '_blank');
    await expect(directions).toHaveAttribute('rel', 'noopener');
    await expect(first.getByRole('button', { name: en['map.show'] })).toBeVisible();
    await shot(page, testInfo, `plan-walk-${colorScheme}`);
  }

  if (browserName !== 'chromium') return;
  await cards(page).first().getByRole('button', { name: en['map.show'] }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { level: 2 })).toHaveText(fill('plan.walkTo', { stop: stopName(pair!.to) }));
  await sheet.getByRole('button', { name: en['sheet.handle'] }).click();
  const listed = (id: string) => stopName(id) + (stopById(id).approx ? en['route.approx'] : '');
  await expect(sheet.getByRole('listitem')).toHaveText([listed(pair!.from), listed(pair!.to)]);
});

test.describe('desktop', () => {
  test.use(DESKTOP);

  test('choosing the walk shows walking directions and the map in the detail pane, without repeating the walk card (#139)', async ({ page }, testInfo) => {
    const pair = walkPair();
    test.skip(!pair, 'No two stops are within walking distance');

    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(planUrl(pair!.from, pair!.to));
      const walk = page.locator('.pane-list').getByRole('article').first();
      await expect(walk).toContainText(en['plan.walk']);
      await expect(walk.getByRole('link', { name: en['plan.walkDirections'] })).toHaveCount(0);

      const pick = walk.getByRole('link');
      await pick.click();
      await expect(page).toHaveURL(/#\/plan\?.*trip=walk$/);
      await expect(pick).toHaveAttribute('aria-current', 'true');

      const detail = page.locator('.pane-detail').getByRole('article');
      await expect(detail).toContainText(fill('plan.walkTo', { stop: stopName(pair!.to) }));
      await expect(detail.getByRole('link', { name: en['plan.walkDirections'] })).toHaveAttribute(
        'href',
        mapsLink(stopById(pair!.to), 'directions', stopById(pair!.from))!,
      );
      await expect(detail.getByRole('button', { name: en['map.show'] })).toHaveCount(0);
      await expect(detail.getByRole('heading', { level: 3 })).toHaveText(fill('plan.walkTo', { stop: stopName(pair!.to) }));
      await expect(detail.getByRole('heading', { level: 3 })).toBeFocused();
      if (testInfo.project.name === 'android-chromium') await stillMap(detail);
      await shot(page, testInfo, `plan-walk-desktop-${colorScheme}`);
    }
  });
});

test('no bus between the two says so and offers another destination', async ({ page }, testInfo) => {
  const pair = findPair((options) => options.length === 0);
  test.skip(!pair, 'A bus goes between every pair of stops');

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(planUrl(pair!.from, pair!.to));
    await expect(page.getByText(en['state.noRoute'])).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    await shot(page, testInfo, `plan-empty-${colorScheme}`);
  }

  await page.getByRole('button', { name: en['plan.changeTo'] }).click();
  await expect(page.getByRole('searchbox', { name: en['search.hint'] })).toBeFocused();
});

test.describe('from my location', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

  test('the destination is remembered, pinned and swapped with my location', async ({ page }) => {
    await page.goto(`./#/plan?to=stop:${KAIKAMBA}`);
    const fromField = planEnd(page, 'plan.from');
    const toField = planEnd(page, 'plan.to');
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
    await pickStop(page, 'plan.to', KAIKAMBA);
    await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}$`));
    await expect(cards(page).first()).toBeVisible();
  });

  test('a stop picked in search for From keeps the destination', async ({ page }) => {
    await page.goto(`./#/plan?to=stop:${KAIKAMBA}`);
    await pickStop(page, 'plan.from', STATE_BANK);
    await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${KAIKAMBA}&from=stop:${STATE_BANK}$`));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(planEnd(page, 'plan.from')).toContainText(stopName(STATE_BANK));
    await expect(planEnd(page, 'plan.to')).toContainText(stopName(KAIKAMBA));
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
