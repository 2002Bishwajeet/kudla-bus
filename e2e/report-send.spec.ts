import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test';
import { answerReports, en, fixSheet, fixStrings, markHere, queuedReports, REPORTS_ORIGIN, STATE_BANK, STATE_BANK_BUS_STAND, stopName } from './helpers';

test.use({ geolocation: { ...STATE_BANK_BUS_STAND, accuracy: 12 }, permissions: ['geolocation'] });

async function answering(context: BrowserContext, status: number) {
  const requests: Request[] = [];
  context.on('request', (r) => r.url().startsWith(REPORTS_ORIGIN) && requests.push(r));
  await context.unroute(`${REPORTS_ORIGIN}/**`);
  await answerReports(context, status);
  return requests;
}

async function sendHere(page: Page, context: BrowserContext) {
  const sheet = await markHere(page, context);
  await sheet.getByRole('group', { name: en['mark.bus'] }).locator('.filter-chip').first().click();
  await sheet.getByRole('group', { name: en['mark.toward'] }).locator('.filter-chip').first().click();
  await sheet.getByRole('button', { name: en['here.send'] }).click();
}

const expectStopMark = (request: Request, extra: object = {}) => {
  expect(request.url()).toBe(`${REPORTS_ORIGIN}/reports`);
  expect(request.method()).toBe('POST');
  expect(request.postDataJSON()).toMatchObject({
    kind: 'stop-mark',
    stopId: STATE_BANK,
    lat: expect.any(Number),
    lon: expect.any(Number),
    appVersion: expect.any(String),
    ...extra,
  });
};

test('a stop mark from the rider\'s location is POSTed to /reports and leaves nothing queued', async ({ page, context }) => {
  const requests = await answering(context, 201);
  await sendHere(page, context);
  await expect(page.getByText(en['report.sent'])).toBeVisible();
  await expect(page.getByText(en['report.queued'])).toHaveCount(0);

  expect(requests).toHaveLength(1);
  expectStopMark(requests[0]);
  expect(await queuedReports(page)).toEqual([]);
});

test('a stop mark picked on the map is POSTed to /reports and leaves nothing queued', async ({ page, context }, testInfo) => {
  test.skip(!testInfo.project.name.includes('chromium'), 'the map pick runs in Chromium only');
  const requests = await answering(context, 201);
  await page.goto('./');
  const card = page.getByRole('main').locator('.stop-card').filter({ hasText: stopName(STATE_BANK) });
  await card.getByRole('button', { name: en['fix.button'], exact: true }).click();
  await fixSheet(page, STATE_BANK).getByRole('button', { name: fixStrings['fix.map'] }).click();
  await page.getByRole('dialog', { name: fixStrings['fix.map'] }).getByRole('button', { name: en['search.useSpot'] }).click();
  await expect(page.getByText(en['report.sent'])).toBeVisible();

  expect(requests).toHaveLength(1);
  expectStopMark(requests[0], { source: 'map' });
  expect(await queuedReports(page)).toEqual([]);
});

test('a worker answer of 404 leaves the report queued', async ({ page, context }) => {
  const requests = await answering(context, 404);
  await sendHere(page, context);
  await expect(page.getByText(en['report.queued'])).toBeVisible();
  expect(requests.length).toBeGreaterThan(0);
  expect(await queuedReports(page)).toHaveLength(1);
});

test('a report queued while the worker answered 503 goes out on the next page load once it answers 201', async ({ page, context }) => {
  await answerReports(context, 503);
  await sendHere(page, context);
  await expect(page.getByText(en['report.queued'])).toBeVisible();
  expect(await queuedReports(page)).toHaveLength(1);

  const requests = await answering(context, 201);
  await page.reload();
  await expect.poll(() => queuedReports(page)).toEqual([]);
  expectStopMark(requests[0]);
});
