import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Network } from '../src/types';

interface GoldenTrip {
  name: string;
  from: [number, number];
  to: string;
  expect: { firstRoute: string; changes: number };
}

const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const en = read<Record<string, string>>('src/i18n/en.json');
const net = read<Network>('public/data/network.json');
const trips = read<GoldenTrip[]>('tests/golden-trips.json');
const stopName = (id: string) => net.stops.find((s) => s.id === id)!.name.en;

test.use({ permissions: ['geolocation'] });

for (const trip of trips) {
  test(`golden trip: ${trip.name}`, async ({ page, context }, testInfo) => {
    const [latitude, longitude] = trip.from;
    await context.setGeolocation({ latitude, longitude });

    await page.goto('./#/plan');
    // Playwright supports service-worker networking fully only in Chromium; WebKit plans the trip online.
    if (testInfo.project.name === 'android-chromium') {
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await page.reload();
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
      await expect(page.getByText(en['plan.pickTo'])).toBeVisible();
      await context.setOffline(true);
    }

    await page.getByRole('button', { name: new RegExp(`^${en['plan.to']}`) }).click();
    await page.getByRole('searchbox', { name: en['search.hint'] }).fill(stopName(trip.to));
    const stops = page.getByRole('region', { name: en['search.stops'] });
    await stops.getByRole('button').filter({ hasText: stopName(trip.to) }).first().click();
    await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${trip.to}$`));

    const first = page.getByRole('main').getByRole('article').first();
    await expect(first.getByRole('link').first()).toHaveAccessibleName(
      en['route.plate'].replace('{number}', trip.expect.firstRoute),
    );
    await expect(first).toContainText(en[`plan.changes.${trip.expect.changes}`]);
  });
}

// Lighthouse 12+ dropped the installable-manifest audit, so Chrome's own installability check stands in (spec: Acceptance checks).
test('the app is installable', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'android-chromium', 'Installability errors come from the Chrome DevTools Protocol');

  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Playwright contexts are off-the-record profiles, which Chrome always reports as an installability error.
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([]);
});
