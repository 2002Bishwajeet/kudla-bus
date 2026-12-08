import { expect, test, type Page } from '@playwright/test';
import { stopsWithin } from '../src/routing/geo';
import {
  BENGALURU,
  KAIKAMBA,
  STATE_BANK,
  STATE_BANK_BUS_STAND,
  cards,
  en,
  evidenceBoth,
  failGeolocation,
  fill,
  net,
  planUrl,
  plate,
  read,
  searchDialog,
} from './helpers';

const kn = read<Record<string, string>>('src/i18n/kn.json');
const hi = read<Record<string, string>>('src/i18n/hi.json');

const NEAR_BUS_STAND = { latitude: 12.8622, longitude: 74.83735 };
const PHONE_320 = { width: 320, height: 640 };
const main = (page: Page) => page.getByRole('main');
const snackbar = (page: Page) => page.locator('.snackbar');
const pinButton = (page: Page) => page.getByRole('button', { name: /^Pin / });
const stored = (page: Page, key: string, value: unknown) =>
  page.addInitScript(([k, v]) => localStorage.setItem(k as string, JSON.stringify(v)), [key, value]);
const fivePins = [1, 2, 3, 4, 5].map((n) => ({ name: `Place ${n}`, kind: 'place', id: `place-${n}`, lat: 12.87, lon: 74.84 }));
const hangGeolocation = (page: Page) =>
  page.addInitScript(() =>
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { watchPosition: () => 1, getCurrentPosition() {}, clearWatch() {} },
    }),
  );

test.skip(({ browserName }) => browserName !== 'chromium', 'Screenshots are taken at Pixel 5 only');

test.describe('Nearby', () => {
  test('finding you, with no fix yet', async ({ page }, testInfo) => {
    await hangGeolocation(page);
    await stored(page, 'mb:v1:locationOk', true);
    await page.goto('./');
    await expect(main(page).getByText(en.locating)).toBeVisible();
    await evidenceBoth(page, testInfo, 'nearby-finding');
  });

  test('last-known stops with the ask card, at 393 and 320 px', async ({ page }, testInfo) => {
    await stored(page, 'mb:v1:lastfix', { lat: STATE_BANK_BUS_STAND.latitude, lon: STATE_BANK_BUS_STAND.longitude, t: 0 });
    await page.goto('./');
    await expect(main(page).getByText(en['location.lastKnown'])).toBeVisible();
    await expect(page.getByRole('region', { name: en['location.nearbyTitle'] })).toBeVisible();
    await evidenceBoth(page, testInfo, 'nearby-last-known');

    await page.setViewportSize(PHONE_320);
    await evidenceBoth(page, testInfo, 'nearby-last-known-320');
  });

  test('could not get your location', async ({ context, page }, testInfo) => {
    await context.grantPermissions(['geolocation']);
    await failGeolocation(page, 2);
    await stored(page, 'mb:v1:locationOk', true);
    await page.goto('./');
    await expect(main(page).getByText(en['here.off'])).toBeVisible();
    await evidenceBoth(page, testInfo, 'nearby-no-fix');
  });

  test('ask and denied cards at 320 px', async ({ page }, testInfo) => {
    await page.setViewportSize(PHONE_320);
    await page.goto('./');
    await expect(page.getByRole('region', { name: en['location.nearbyTitle'] })).toBeVisible();
    await evidenceBoth(page, testInfo, 'nearby-ask-320');

    await failGeolocation(page, 1);
    await page.reload();
    await page.getByRole('button', { name: en['location.use'] }).click();
    const card = page.getByRole('region', { name: en['location.offTitle'] });
    await expect(card).toBeVisible();
    await card.getByText(en['location.howOn']).click();
    await evidenceBoth(page, testInfo, 'nearby-denied-320');
  });

  for (const [lang, dict] of [['kn', kn], ['hi', hi]] as const) {
    test(`ask card and nearby stops in ${lang} at 320 px`, async ({ context, page }, testInfo) => {
      await page.setViewportSize(PHONE_320);
      await stored(page, 'mb:v1:lang', lang);
      await page.goto('./');
      await expect(page.getByRole('region', { name: dict['location.nearbyTitle'] })).toBeVisible();
      await evidenceBoth(page, testInfo, `nearby-ask-${lang}-320`);

      await context.grantPermissions(['geolocation']);
      await context.setGeolocation(STATE_BANK_BUS_STAND);
      await page.getByRole('button', { name: dict['location.use'] }).click();
      await expect(main(page).getByRole('list', { name: new RegExp('^' + dict['nearby.routesAt'].split('{')[0]) })).toHaveCount(3);
      await evidenceBoth(page, testInfo, `nearby-${lang}-320`);
    });
  }

  test('no bus stop nearby names the nearest stop', async ({ context, page }, testInfo) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation(BENGALURU);
    await page.goto('./');
    await expect(main(page).getByText(en['state.noStopNearby'].split('{')[0])).toBeVisible();
    await evidenceBoth(page, testInfo, 'nearby-none-near');
  });

  test('a filter that leaves no stops offers Show all buses', async ({ context, page }, testInfo) => {
    const operatorsAt = (id: string) => new Set(net.routes.filter((r) => r.stopIds.includes(id)).map((r) => r.operator));
    const spot = net.stops
      .flatMap((s) => (['ksrtc', 'private'] as const).map((operator) => ({ s, operator, near: stopsWithin(net, s, 1500).slice(0, 3) })))
      .find(({ near, operator }) => near.length > 0 && near.every((n) => !operatorsAt(n.stop.id).has(operator)));
    test.skip(!spot, 'Every stop has both operators within 1.5 km');

    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: spot!.s.lat, longitude: spot!.s.lon });
    await stored(page, 'mb:v1:operator', spot!.operator);
    await page.goto('./');
    await expect(main(page).getByRole('button', { name: en['filter.showAll'] })).toBeVisible();
    await evidenceBoth(page, testInfo, 'nearby-filter-empty');
  });

  test.describe('with a fix', () => {
    test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

    test('a pressed pin toggle', async ({ page }, testInfo) => {
      await page.goto('./');
      await pinButton(page).first().click();
      await expect(pinButton(page).first()).toHaveAttribute('aria-pressed', 'true');
      await evidenceBoth(page, testInfo, 'nearby-pinned');
    });

    test('the pins-full snackbar with the Locate me button lifted', async ({ page }, testInfo) => {
      await stored(page, 'mb:v1:pinned', fivePins);
      await evidenceBoth(page, testInfo, 'nearby-pins-full', async () => {
        await page.goto('./');
        await pinButton(page).first().click();
        await expect(snackbar(page)).toContainText(en['nearby.pinsFull']);
      });
    });
  });
});

test.describe('Search', () => {
  const RECENTS = [
    { kind: 'stop', id: 'kankanady', label: 'Kankanady' },
    { kind: 'route', id: '45f', label: '45F' },
  ];
  for (const width of [393, 320]) {
    test(`empty with recents, and no results, at ${width} px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 640 });
      await stored(page, 'mb:v1:recents', RECENTS);
      await page.goto('./');
      await page.getByRole('button', { name: en['search.hint'] }).click();
      await expect(searchDialog(page).getByRole('region', { name: en['search.recent'] })).toBeVisible();
      await evidenceBoth(page, testInfo, `search-recents-${width}`);

      await searchDialog(page).getByRole('searchbox', { name: en['search.hint'] }).fill('zzzzqq');
      await expect(searchDialog(page).getByText(en['search.none'])).toBeVisible();
      await evidenceBoth(page, testInfo, `search-none-${width}`);
    });
  }
});

test.describe('Settings', () => {
  test('the middle of the page: pinned places, Clear recents, data version', async ({ page }, testInfo) => {
    await stored(page, 'mb:v1:pinned', fivePins.slice(0, 3));
    await page.goto('./#/settings');
    const pinned = page.getByRole('heading', { name: en['settings.pinned'] });
    await expect(pinned).toBeVisible();
    await expect(page.getByRole('heading', { name: en['settings.dataVersion'] })).toBeVisible();
    await evidenceBoth(page, testInfo, 'settings-middle', () =>
      pinned.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' })),
    );
  });

  test.describe('offline map', () => {
    // Without the service worker, page.route also sees the map downloads.
    test.use({ serviceWorkers: 'block' });

    test('a failed download offers Retry', async ({ page }, testInfo) => {
      await page.route('**/map/**', (route) => route.abort());
      await evidenceBoth(page, testInfo, 'settings-offline-map-failed', async () => {
        await page.goto('./#/settings');
        await page.getByRole('button', { name: /^Download/ }).click();
        await expect(snackbar(page)).toContainText(en['offlineMap.failed']);
        await expect(snackbar(page).getByRole('button', { name: en['action.retry'] })).toBeVisible();
      });
    });
  });
});

test('the offline-before-first-cache message', async ({ page }, testInfo) => {
  await page.route('**/data/network.json', (route) => route.abort());
  await page.goto('./#/plan');
  await expect(page.getByText(en['state.offlineFirst'])).toBeVisible();
  await evidenceBoth(page, testInfo, 'offline-first');
});

test.describe('Plan', () => {
  test('walk then bus', async ({ context, page }, testInfo) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation(NEAR_BUS_STAND);
    await page.goto(`./#/plan?to=stop:${KAIKAMBA}`);
    await expect(cards(page).first().getByText(en['plan.walkTo'].split('{')[0])).toBeVisible();
    await evidenceBoth(page, testInfo, 'plan-walk-then-bus');
  });

  test('a timing that may have changed', async ({ page }, testInfo) => {
    await page.goto(planUrl('ksrtc-bus-stand', 'polali'));
    await expect(cards(page).filter({ hasText: en.mayHaveChanged }).first()).toBeVisible();
    await evidenceBoth(page, testInfo, 'plan-may-have-changed');
  });

  test('results at 320 px', async ({ page }, testInfo) => {
    await page.setViewportSize(PHONE_320);
    await page.goto(planUrl(STATE_BANK, KAIKAMBA));
    await expect(cards(page).first()).toBeVisible();
    await evidenceBoth(page, testInfo, 'plan-results-320');
  });

  for (const [lang, dict] of [['kn', kn], ['hi', hi]] as const) {
    test(`the card and the route page in ${lang}`, async ({ page }, testInfo) => {
      await stored(page, 'mb:v1:lang', lang);
      await page.goto(planUrl(STATE_BANK, KAIKAMBA));
      await expect(cards(page).first()).toBeVisible();
      await evidenceBoth(page, testInfo, `plan-${lang}`);

      await page.goto(`./#/route/${net.routes.find((r) => r.number === '45C')!.id}`);
      await expect(page.getByRole('heading', { level: 1 }).getByRole('img', { name: dict['route.plate'].replace('{number}', '45C') })).toBeVisible();
      await evidenceBoth(page, testInfo, `route-${lang}`);
    });
  }
});

test.describe('Routes', () => {
  const route45C = net.routes.find((r) => r.number === '45C')!;

  test('the list and a route page at 320 px', async ({ page }, testInfo) => {
    await page.setViewportSize(PHONE_320);
    await page.goto('./#/routes');
    await expect(main(page).getByRole('listitem').first()).toBeVisible();
    await evidenceBoth(page, testInfo, 'routes-list-320');

    await page.goto(`./#/route/${route45C.id}`);
    await expect(page.getByRole('heading', { level: 1, name: plate('45C') })).toBeVisible();
    await evidenceBoth(page, testInfo, 'route-detail-320');
  });

  test('a search with no results', async ({ page }, testInfo) => {
    await page.goto('./#/routes');
    await page.getByRole('searchbox', { name: en['routes.search'] }).fill('zzzz');
    await expect(main(page)).toContainText(fill('routes.none', { q: 'zzzz' }));
    await evidenceBoth(page, testInfo, 'routes-none');
  });

  test('a route that is not in the data', async ({ page }, testInfo) => {
    await page.goto('./#/route/no-such-route');
    await expect(main(page)).toContainText(en['route.notFound']);
    await evidenceBoth(page, testInfo, 'route-not-found');
  });

  test('the departures block, with a timing that may have changed', async ({ page }, testInfo) => {
    const route = net.routes.find((r) => r.departures?.length);
    test.skip(!route, 'No route has departures');
    await page.goto(`./#/route/${route!.id}`);
    await expect(main(page).locator('.departures')).toContainText(en.mayHaveChanged);
    await evidenceBoth(page, testInfo, 'route-departures');
  });

  test('a number that may have changed', async ({ page }, testInfo) => {
    const route = net.routes.find((r) => r.numberConfidence === 'old');
    test.skip(!route, 'No route has an old number');
    await page.goto(`./#/route/${route!.id}`);
    await expect(main(page).getByText(en.numberChanged)).toBeVisible();
    await evidenceBoth(page, testInfo, 'route-number-changed');
  });

  test.describe('the I am here panel', () => {
    const HERE = { latitude: 12.88123, longitude: 74.84321 };
    const gapRoute = net.routes.find((r) => r.missing?.some((m) => m.after >= 0))!;
    const gapName = gapRoute.missing!.find((m) => m.after >= 0)!.names[0];
    const gapRow = (page: Page) =>
      main(page)
        .getByRole('list', { name: en['route.stops'] })
        .getByRole('listitem')
        .filter({ hasText: gapName })
        .filter({ hasText: en['route.unlocated'] })
        .first();
    const imHere = (page: Page) => gapRow(page).getByRole('button', { name: `${en['here.button']}: ${gapName}`, exact: true });
    const centre = (page: Page) => gapRow(page).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));

    test('finding your location', async ({ page }, testInfo) => {
      await hangGeolocation(page);
      await page.goto(`./#/route/${gapRoute.id}`);
      await imHere(page).click();
      await expect(gapRow(page).getByText(en['here.locating'])).toBeVisible();
      await evidenceBoth(page, testInfo, 'here-locating', () => centre(page));
    });

    test('location is off', async ({ page }, testInfo) => {
      await failGeolocation(page, 1);
      await page.goto(`./#/route/${gapRoute.id}`);
      await imHere(page).click();
      await expect(gapRow(page).getByRole('status')).toHaveText(en['here.off']);
      await gapRow(page).getByText(en['location.howOn']).click();
      await evidenceBoth(page, testInfo, 'here-off', () => centre(page));
    });

    test.describe('with a rough fix', () => {
      test.use({ geolocation: { ...HERE, accuracy: 200 }, permissions: ['geolocation'] });

      test('says the fix is rough', async ({ page }, testInfo) => {
        await page.goto(`./#/route/${gapRoute.id}`);
        await imHere(page).click();
        await expect(gapRow(page).getByRole('status')).toHaveText(fill('here.rough', { m: 200 }));
        await evidenceBoth(page, testInfo, 'here-rough', () => centre(page));
      });
    });

    test.describe('with a good fix', () => {
      test.use({ geolocation: { ...HERE, accuracy: 12 }, permissions: ['geolocation'] });

      test('offline, it cannot send', async ({ context, page }, testInfo) => {
        await page.goto(`./#/route/${gapRoute.id}`);
        await context.setOffline(true);
        await imHere(page).click();
        await expect(gapRow(page).getByText(en['report.offline'])).toBeVisible();
        await evidenceBoth(page, testInfo, 'here-offline', () => centre(page));
      });
    });
  });
});
