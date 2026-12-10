import { expect, test } from '@playwright/test';
import { plan } from '../src/routing/plan';
import { rides } from '../src/trip';
import { cards, DESKTOP, detailPane, evidenceBoth, fill, net, planUrl, prefix, STATE_BANK, stopName } from './helpers';

const JUNCTION = 'kankanady';
const [ride] = rides(plan(net, { stopId: JUNCTION }, { stopId: STATE_BANK })[0]);
const next = stopName(ride.stopIds[1]);

test('the plan names where the bus is going, its next stop and the side to wait on (#297)', async ({ page }, testInfo) => {
  expect(net.routes.find((r) => r.id === ride.routeId)!.from, 'the bus runs back toward State Bank').toBe(STATE_BANK);
  await page.addInitScript(() => localStorage.setItem('mb:v1:iosBanner', 'true'));
  await page.goto(planUrl(JUNCTION, STATE_BANK));
  const first = cards(page).first();
  await expect(first).toContainText(fill('plan.board', { stop: stopName(JUNCTION) }));
  await expect(first.getByText(prefix('plan.heading')).first()).toHaveText(fill('plan.heading', { to: stopName(STATE_BANK), next }));
  await expect(first.getByText(fill('plan.side', { stop: next }))).toBeVisible();
  if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'direction-plan-phone');
});

test.describe('desktop', () => {
  test.use(DESKTOP);

  test('the stop screen groups its buses by the way they go (#297)', async ({ page }, testInfo) => {
    await page.goto(`./#/nearby?stop=${JUNCTION}`);
    const pane = detailPane(page);
    await expect(pane.getByRole('heading', { level: 2 })).toHaveText(stopName(JUNCTION));
    const groups = pane.getByRole('heading', { level: 3, name: prefix('nearby.toward') });
    expect(await groups.count()).toBeGreaterThan(1);
    const toFalnir = pane.getByRole('list', { name: new RegExp(`^${fill('nearby.toward', { stop: stopName('falnir') })}`) });
    await expect(toFalnir.getByRole('link').first()).toHaveAttribute('href', /^#\/route\/.+$/);
    if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'direction-stop-desktop');
  });
});
