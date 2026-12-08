import { expect, test } from '@playwright/test';
import { cards, controlledByServiceWorker, en, pickStop, plate, read, serviceWorkerReady } from './helpers';

interface GoldenTrip {
  name: string;
  from: [number, number];
  to: string;
  expect: { firstRoute: string; changes: number };
}

const trips = read<GoldenTrip[]>('tests/golden-trips.json');

test.use({ permissions: ['geolocation'] });

for (const trip of trips) {
  test(`golden trip: ${trip.name}`, async ({ page, context }, testInfo) => {
    const [latitude, longitude] = trip.from;
    await context.setGeolocation({ latitude, longitude });

    await page.goto('./#/plan');
    // Playwright supports service-worker networking fully only in Chromium; WebKit plans the trip online.
    if (testInfo.project.name === 'android-chromium') {
      await controlledByServiceWorker(page);
      await expect(page.getByText(en['plan.pickTo'])).toBeVisible();
      await context.setOffline(true);
    }

    await pickStop(page, 'plan.to', trip.to);
    await expect(page).toHaveURL(new RegExp(`#/plan\\?to=stop:${trip.to}$`));

    const first = cards(page).first();
    await expect(first.getByRole('link').first()).toHaveAccessibleName(plate(trip.expect.firstRoute));
    await expect(first).toContainText(en[`plan.changes.${trip.expect.changes}`]);
  });
}

// Lighthouse 12+ dropped the installable-manifest audit, so Chrome's own installability check stands in (spec: Acceptance checks).
test('the app is installable', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'android-chromium', 'Installability errors come from the Chrome DevTools Protocol');

  await page.goto('./');
  await serviceWorkerReady(page);
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Playwright contexts are off-the-record profiles, which Chrome always reports as an installability error.
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([]);
});
