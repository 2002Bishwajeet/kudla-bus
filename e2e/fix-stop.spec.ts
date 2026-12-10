import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { DESKTOP, detailPane, en, evidenceBoth, fixSheet, fixStrings, net, shootBoth, STATE_BANK, STATE_BANK_BUS_STAND, stillMap, stopName } from './helpers';

const queued = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:reports') || '[]').map((q: { report: unknown }) => q.report));

async function pickOnMap(page: Page, testInfo: TestInfo, size: string) {
  await fixSheet(page, STATE_BANK).getByRole('button', { name: fixStrings['fix.map'] }).click();
  const pick = page.getByRole('dialog', { name: fixStrings['fix.map'] });
  await expect(pick.getByRole('heading', { name: fixStrings['fix.map'] })).toBeVisible();
  await evidenceBoth(page, testInfo, `fix-stop-map-${size}`, () => stillMap(pick));
  await pick.getByRole('button', { name: en['search.useSpot'] }).click();
  await expect(page.getByText(en['report.queued'])).toBeVisible();
  const [report] = await queued(page);
  expect(report).toMatchObject({ kind: 'stop-mark', stopId: STATE_BANK, source: 'map' });
  expect(report).not.toHaveProperty('accuracy');
}

test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

test.describe('phone', () => {
  test('the stop card names Fix this stop; its sheet offers three ways; the map pick sends a map mark (#244)', async ({ page }, testInfo) => {
    test.slow();
    const shots = testInfo.project.name === 'android-chromium';
    await page.goto('./');
    const card = page.getByRole('main').locator('.stop-card').filter({ hasText: stopName(STATE_BANK) });
    const fix = card.getByRole('button', { name: en['fix.button'], exact: true });
    await expect(fix).toBeVisible();
    if (shots) await evidenceBoth(page, testInfo, 'fix-stop-card-phone');

    await fix.click();
    const sheet = fixSheet(page, STATE_BANK);
    await expect(sheet.getByRole('button', { name: fixStrings['fix.here'], exact: true })).toBeVisible();
    if (testInfo.project.name.includes('chromium')) await expect(sheet.getByRole('button', { name: fixStrings['fix.map'] })).toBeVisible();
    await expect(sheet.getByRole('button', { name: fixStrings['fix.other'] })).toBeVisible();
    if (shots) await evidenceBoth(page, testInfo, 'fix-stop-sheet-phone');

    if (shots) await pickOnMap(page, testInfo, 'phone');
  });

  test('scrolled down, the sheet sits flush on the bottom edge and opens with no ring on its close button (#287)', async ({ page }, testInfo) => {
    await page.goto('./');
    const main = page.getByRole('main');
    await main.locator('button.all-routes').first().click();
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    const scrolled = await page.evaluate(() => scrollY);
    expect(scrolled, 'the page is scrolled down').toBeGreaterThan(0);

    await main.locator('.stop-card').last().getByRole('button', { name: en['fix.button'], exact: true }).click();
    const sheet = page.getByRole('dialog');
    const close = sheet.getByRole('button', { name: en['action.close'], exact: true });
    await expect(sheet).toBeVisible();
    await expect(close).not.toBeFocused();
    await expect(sheet.getByRole('heading', { level: 2 })).toBeFocused();

    const settled = () => sheet.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => {}));
    await settled();
    const at = await sheet.evaluate((d) => {
      const box = (selector: string) => d.querySelector(selector)!.getBoundingClientRect();
      const inside = (y: number) => d.contains(document.elementFromPoint(innerWidth / 2, y));
      const [sheet, behind, title] = [box('.sheet'), box('.sheet-behind'), box('.sheet-title')];
      return {
        bottomGap: Math.abs(innerHeight - sheet.bottom),
        behindTop: behind.top,
        behindReachesSheet: behind.bottom >= sheet.top,
        belowTitle: inside(title.bottom + 8) && inside(innerHeight - 2),
      };
    });
    expect(at.bottomGap, "the sheet's bottom edge is the screen's").toBeLessThanOrEqual(1);
    expect(Math.abs(at.behindTop), 'the dimmed area starts at the top').toBeLessThanOrEqual(1);
    expect(at.behindReachesSheet, 'the dimmed area reaches the sheet').toBe(true);
    expect(at.belowTitle, 'below the title is the sheet, not the page').toBe(true);
    expect(await page.evaluate(() => scrollY), 'opening the sheet leaves the page where it was').toBe(scrolled);
    await shootBoth(page, testInfo, 'fix-stop-sheet-scrolled', settled);

    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    const ring = await close.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const out = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      return { shown: el.matches(':focus-visible'), left: box.left - out, right: box.right + out, width: document.documentElement.clientWidth };
    });
    expect(ring.shown, 'a keyboard user sees the ring').toBe(true);
    expect(ring.left).toBeGreaterThanOrEqual(0);
    expect(ring.right, 'the ring stays on screen').toBeLessThanOrEqual(ring.width);
  });

  test('a route page stop row opens the sheet without the route line drawn over its choices (#244)', async ({ page }, testInfo) => {
    const route = net.routes.find((r) => r.stopIds.includes(STATE_BANK))!;
    await page.goto(`./#/route/${route.id}`);
    await page.getByRole('button', { name: `${en['fix.button']}: ${stopName(STATE_BANK)}`, exact: true }).click();
    const sheet = fixSheet(page, STATE_BANK);
    const here = sheet.getByRole('button', { name: fixStrings['fix.here'], exact: true });
    await expect(here).toBeVisible();
    const look = await here.evaluate((el) => ({
      dot: getComputedStyle(el, '::after').content,
      line: getComputedStyle(el.querySelector('.list-item-text')!, '::before').content,
    }));
    expect(look).toEqual({ dot: 'none', line: 'none' });
    if (testInfo.project.name === 'android-chromium') await evidenceBoth(page, testInfo, 'fix-stop-route-sheet-phone');
  });

  test('Something else is wrong sends a problem report about the stop (#244)', async ({ page }) => {
    await page.goto('./');
    const card = page.getByRole('main').locator('.stop-card').filter({ hasText: stopName(STATE_BANK) });
    await card.getByRole('button', { name: en['fix.button'], exact: true }).click();
    const sheet = fixSheet(page, STATE_BANK);
    await sheet.getByRole('button', { name: fixStrings['fix.other'] }).click();
    await sheet.getByRole('textbox', { name: en['report.what'] }).fill('The stop has moved across the road');
    await sheet.getByRole('button', { name: en['report.send'] }).click();
    await expect(sheet).toBeHidden();
    const [report] = await queued(page);
    expect(report).toMatchObject({ kind: 'problem', stopId: STATE_BANK, text: 'The stop has moved across the road' });
  });

  test('Settings → About: Report a problem names the stop found with the search (#244)', async ({ page }) => {
    await page.goto('./#/settings');
    await page.getByRole('main').getByRole('button', { name: en['report.problem'] }).click();
    await page.getByRole('searchbox', { name: en['report.stop'] }).fill(stopName(STATE_BANK));
    await page.getByRole('group', { name: en['report.stop'] }).getByText(stopName(STATE_BANK), { exact: true }).click();
    await page.getByRole('textbox', { name: en['report.what'] }).fill('Buses skip this stop at night');
    await page.getByRole('button', { name: en['report.send'] }).click();
    await expect(page.getByText(en['report.queued'])).toBeVisible();
    const [report] = await queued(page);
    expect(report).toMatchObject({ kind: 'problem', stopId: STATE_BANK, text: 'Buses skip this stop at night' });
  });
});

test.describe('desktop', () => {
  test.use(DESKTOP);

  test('the stop detail ends with Wrong place or name? Fix this stop; its sheet and the map pick (#244)', async ({ page }, testInfo) => {
    test.slow();
    test.skip(testInfo.project.name !== 'android-chromium', 'evidence once');
    await page.goto(`./#/nearby?stop=${STATE_BANK}`);
    const row = detailPane(page).getByRole('button', { name: en['fix.row'], exact: true });
    await expect(row).toBeVisible();
    await stillMap(detailPane(page));
    await evidenceBoth(page, testInfo, 'fix-stop-detail-desktop', async () => {
      await row.scrollIntoViewIfNeeded();
      await stillMap(detailPane(page));
    });

    await row.click();
    await expect(fixSheet(page, STATE_BANK).getByRole('button', { name: fixStrings['fix.here'], exact: true })).toBeVisible();
    await evidenceBoth(page, testInfo, 'fix-stop-sheet-desktop');
    await pickOnMap(page, testInfo, 'desktop');
  });
});
