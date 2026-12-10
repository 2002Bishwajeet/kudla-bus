import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { DESKTOP, KAIKAMBA, STATE_BANK_BUS_STAND, detailPane, en, evidence, listPane, net, planEnd, prefix, searchDialog, settle, stopCardLink } from './helpers';

const route = net.routes.find((r) => r.number === '45C')!;
const searchBar = (page: Page) => page.getByRole('button', { name: en['search.hint'] });
const searchBox = (page: Page) => searchDialog(page).getByRole('searchbox', { name: en['search.hint'] });
const pinButton = (page: Page) => page.getByRole('button', { name: prefix('nearby.pin') }).first();
const busesAt = (scope: Locator) => scope.getByRole('list', { name: prefix('nearby.routesAt') }).first();
const running = (page: Page) => page.evaluate(() => document.getAnimations().length);
const ending = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).length);
const onTop = (el: Locator) =>
  el.evaluate((box) => {
    const r = box.getBoundingClientRect();
    return box.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
const SCHEMES = ['light', 'dark'] as const;
const TABS = [
  ['nearby', (page: Page) => stopCardLink(page.getByRole('main'))],
  ['plan', (page: Page) => planEnd(page, 'plan.to')],
  ['routes', (page: Page) => page.getByRole('main').getByRole('listitem').first()],
] as const;

async function searchOnTop(page: Page) {
  await expect.poll(() => ending(page)).toBe(0);
  await settle(page);
  expect(await onTop(searchBox(page))).toBe(true);
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name !== 'android-chromium') return;
  await settle(page);
  await evidence(page, testInfo, name);
}

test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation'] });

for (const [size, device] of [
  ['phone', {}],
  ['desktop', DESKTOP],
] as const) {
  test.describe(`${size} (#245)`, () => {
    test.use(device);

    test('the search bar opens into the search view and closes back into the bar', async ({ page }, testInfo) => {
      await page.goto('./');
      await expect(searchBar(page)).toBeEnabled();
      for (const colorScheme of SCHEMES) {
        await page.emulateMedia({ colorScheme });
        await shot(page, testInfo, `search-bar-${size}-${colorScheme}`);
        await searchBar(page).click();
        await expect(searchBox(page)).toBeFocused();
        await shot(page, testInfo, `search-open-${size}-${colorScheme}`);
        await page.keyboard.press('Escape');
        await expect(searchDialog(page)).toHaveCount(0);
        await shot(page, testInfo, `search-closed-${size}-${colorScheme}`);
      }
    });

    test('the search box opened from Nearby or Plan sits above the app bar once every animation ends (#273, #275)', async ({ page }, testInfo) => {
      await page.goto('./');
      await searchBar(page).click();
      await searchOnTop(page);
      await page.keyboard.press('Escape');
      await expect(searchDialog(page)).toHaveCount(0);

      await page.goto(`./#/plan?to=stop:${KAIKAMBA}`);
      await expect(planEnd(page, 'plan.from')).toBeVisible();
      for (const colorScheme of SCHEMES) {
        await page.emulateMedia({ colorScheme });
        await planEnd(page, 'plan.from').click();
        await searchOnTop(page);
        await shot(page, testInfo, `search-open-plan-${size}-${colorScheme}`);
        await page.keyboard.press('Escape');
        await expect(searchDialog(page)).toHaveCount(0);
      }

      await page.goto('./');
      await page.getByRole('navigation').getByRole('link', { name: en['nav.plan'] }).click();
      await expect(page).toHaveURL(/#\/plan/);
      await planEnd(page, 'plan.to').click();
      await searchOnTop(page);
    });

    test('Nearby, Plan and Routes open at once, and the active tab keeps its icon and label on the pill (#279)', async ({ page }, testInfo) => {
      await page.goto('./');
      for (const colorScheme of SCHEMES) {
        await page.emulateMedia({ colorScheme });
        for (const [tab, ready] of TABS) {
          await page.getByRole('navigation').getByRole('link', { name: en[`nav.${tab}`] }).click();
          await expect(page).toHaveURL(new RegExp(`#/${tab}$`));
          await expect(ready(page)).toBeVisible();
          await settle(page);
          if (size === 'desktop') {
            const label = page.getByRole('navigation').locator('[aria-current="page"] .nav-label');
            await expect(label).toHaveText(en[`nav.${tab}`]);
            await expect(label).toBeVisible();
            expect(await onTop(label), `${tab} label is topmost on its pill`).toBe(true);
          }
          await shot(page, testInfo, `${tab}-${size}-${colorScheme}`);
        }
      }
    });

    test('the clear button shows only while there is text', async ({ page }) => {
      await page.goto('./');
      await searchBar(page).click();
      const clear = searchDialog(page).getByRole('button', { name: en['search.clear'] });
      await expect(clear).toHaveCount(0);
      await searchBox(page).fill('kankanadi');
      await expect(clear).toBeVisible();
      await clear.click();
      await expect(searchBox(page)).toHaveValue('');
      await expect(clear).toHaveCount(0);
    });

    test('a pinned stop', async ({ page }, testInfo) => {
      await page.goto('./');
      await pinButton(page).click();
      await expect(pinButton(page)).toHaveAttribute('aria-pressed', 'true');
      for (const colorScheme of SCHEMES) {
        await page.emulateMedia({ colorScheme });
        await shot(page, testInfo, `pinned-${size}-${colorScheme}`);
      }
    });

    test('a report that is sent or queued draws a check mark in the snackbar', async ({ page, context }, testInfo) => {
      for (const colorScheme of SCHEMES) {
        await page.goto(`./#/route/${encodeURIComponent(route.id)}`);
        await page.reload();
        await page.emulateMedia({ colorScheme });
        await page.getByRole('button', { name: en['report.wrongBus'] }).click();
        await page.getByRole('textbox', { name: en['report.what'] }).fill('The 45C no longer runs on Sundays.');
        await context.setOffline(true);
        await page.getByRole('button', { name: en['report.send'], exact: true }).click();
        await expect(page.locator('.snackbar')).toContainText(en['report.queued']);
        await expect(page.locator('.snackbar .check')).toBeVisible();
        await shot(page, testInfo, `report-check-${size}-${colorScheme}`);
        await context.setOffline(false);
      }
    });
  });
}

test('the Search online and Choose on map rows slide in, not only fade', async ({ page }) => {
  await page.goto('./');
  await searchBar(page).click();
  await searchBox(page).fill('zzzzqq');
  const row = searchDialog(page).locator('.search-actions > li').first();
  await expect(row).toBeVisible();
  expect(await row.evaluate((li) => getComputedStyle(li).animationName)).toMatch(/\brise\b/);
});

test.describe('reduced motion (#245)', () => {
  test.use({ reducedMotion: 'reduce' });

  test('phone: nothing animates from Nearby to a route', async ({ page }) => {
    await page.goto('./');
    const chip = busesAt(page.getByRole('main')).getByRole('link').first();
    await expect(chip).toHaveAttribute('href', /^#\/route\/.+/);
    await expect.poll(() => running(page)).toBe(0);
    await chip.click();
    await expect(page).toHaveURL(/#\/route\/.+$/);
    await expect(page.getByRole('main').getByRole('list', { name: en['route.stops'] })).toBeVisible();
    await expect.poll(() => running(page)).toBe(0);
  });

  test.describe('desktop', () => {
    test.use(DESKTOP);

    test('nothing animates from Nearby to a stop to a route', async ({ page }) => {
      await page.goto('./');
      const card = stopCardLink(listPane(page));
      await expect(card).toBeVisible();
      await expect.poll(() => running(page)).toBe(0);

      await card.click();
      await expect(page).toHaveURL(/#\/nearby\?stop=.+$/);
      const bus = busesAt(detailPane(page)).getByRole('link').first();
      await expect(bus).toHaveAttribute('href', /^#\/route\/.+$/);
      await expect.poll(() => running(page)).toBe(0);

      await bus.click();
      await expect(page).toHaveURL(/#\/route\/.+$/);
      await expect(detailPane(page).getByRole('list', { name: en['route.stops'] })).toBeVisible();
      await expect.poll(() => running(page)).toBe(0);
    });
  });
});
