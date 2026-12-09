import { expect, test, type Page } from '@playwright/test';
import { STATE_BANK_BUS_STAND, en, evidence, KAIKAMBA, planUrl, prefix, read, STATE_BANK, stillMap } from './helpers';

const kn = read<Record<string, string>>('src/i18n/kn.json');
const hi = read<Record<string, string>>('src/i18n/hi.json');
// Every English UI string that renders as-is (templates render with values filled in).
const english = new Set(Object.values(en).filter((s) => !s.includes('{')));

/** Visible text nodes and accessible labels on the page. */
function shownStrings(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = (n.nodeValue || '').trim();
      if (s && n.parentElement && n.parentElement.getClientRects().length) out.push(s);
    }
    document.querySelectorAll('[aria-label]').forEach((e) => out.push(e.getAttribute('aria-label') || ''));
    return out;
  });
}

async function expectNoEnglish(page: Page, where: string) {
  const leaks = (await shownStrings(page)).filter((s) => english.has(s));
  expect(leaks, `English strings on ${where}`).toEqual([]);
}

const nav = (page: Page) => page.getByRole('navigation');

test('tabs navigate and mark the current destination', async ({ page }) => {
  await page.goto('./');
  await expect(nav(page).getByRole('link', { name: en['nav.nearby'] })).toHaveAttribute('aria-current', 'page');

  for (const [key, hash] of [
    ['nav.plan', '#/plan'],
    ['nav.routes', '#/routes'],
    ['nav.nearby', '#/nearby'],
  ]) {
    const tab = nav(page).getByRole('link', { name: en[key] });
    await tab.click();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await expect(nav(page).locator('[aria-current="page"]')).toHaveCount(1);
  }

  await page.getByRole('banner').getByRole('link', { name: en['nav.settings'] }).click();
  await expect(page.getByRole('heading', { level: 1, name: en['nav.settings'] })).toBeVisible();
  await expect(nav(page).locator('[aria-current="page"]')).toHaveCount(0);

  await page.getByRole('button', { name: en['action.back'] }).click();
  await expect(page).toHaveURL(/#\/nearby$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mangalore Bus' })).toBeVisible();
});

test('the header and Settings say Mangalore Bus, in light and dark (#187)', async ({ page }, testInfo) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 1, name: 'Mangalore Bus' })).toBeVisible();
    await expect(page).toHaveTitle('Mangalore Bus: city bus routes, stops & timings');
    await evidence(page, testInfo, `brand-header-${colorScheme}`);

    await page.goto('./#/settings');
    await expect(page.getByRole('heading', { level: 1, name: en['nav.settings'] })).toBeVisible();
    await expect(page).toHaveTitle(`${en['nav.settings']} · Mangalore Bus`);
    await evidence(page, testInfo, `brand-settings-${colorScheme}`);
  }
});

test('back from a cold deep link stays in the app', async ({ page }) => {
  await page.goto('./#/settings');
  await page.getByRole('button', { name: en['action.back'] }).click();
  await expect(page).toHaveURL(/#\/nearby$/);
});

test('language switch changes every visible string', async ({ page }) => {
  await page.goto('./#/settings');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  for (const [lang, d, name] of [
    ['kn', kn, 'ಕನ್ನಡ'],
    ['hi', hi, 'हिन्दी'],
  ] as const) {
    await page.getByRole('radio', { name }).check();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.getByRole('heading', { level: 1, name: d['nav.settings'] })).toBeVisible();
    await expectNoEnglish(page, `settings (${lang})`);

    for (const key of ['nav.nearby', 'nav.plan', 'nav.routes']) {
      await nav(page).getByRole('link', { name: d[key] }).click();
      await expect(nav(page).getByRole('link', { name: d[key] })).toHaveAttribute('aria-current', 'page');
      await expectNoEnglish(page, `${key} (${lang})`);
    }

    // The choice survives a reload.
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page.getByRole('banner').getByRole('link', { name: d['nav.settings'] }).click();
  }

  await page.getByRole('radio', { name: 'English' }).check();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, name: en['nav.settings'] })).toBeVisible();
});

test('theme choice sets data-theme and persists', async ({ page }) => {
  const html = page.locator('html');
  await page.goto('./#/settings');
  await expect(html).not.toHaveAttribute('data-theme', /./);
  await expect(page.getByText(en['settings.busesNote'], { exact: true })).toBeVisible();

  await page.getByRole('radio', { name: en['settings.themeDark'] }).check();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', { name: en['settings.themeDark'] })).toBeChecked();

  await page.getByRole('radio', { name: en['settings.themeLight'] }).check();
  await expect(html).toHaveAttribute('data-theme', 'light');

  await page.getByRole('radio', { name: en['settings.themeSystem'] }).check();
  await expect(html).not.toHaveAttribute('data-theme', /./);
});

test('theme-color follows the theme chosen in Settings', async ({ page }) => {
  const bar = page.locator('meta[name="theme-color"]');
  const surface = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--surface').trim());
  await page.goto('./#/settings');

  for (const [theme, key] of [['dark', 'settings.themeDark'], ['light', 'settings.themeLight']] as const) {
    await page.getByRole('radio', { name: en[key] }).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const color = await surface();
    await expect(bar).toHaveAttribute('content', color);
  }
});

test('clear recents confirms with an undo snackbar', async ({ page }) => {
  await page.goto('./#/settings');
  await page.evaluate(() =>
    localStorage.setItem('mb:v1:recents', JSON.stringify([{ kind: 'route', id: '37A', label: '37A' }])),
  );
  await page.getByRole('button', { name: en['settings.clearRecents'] }).click();
  await expect(page.getByRole('status')).toHaveCount(1);
  await expect(page.getByRole('status')).toContainText(en['settings.recentsCleared']);
  expect(await page.evaluate(() => localStorage.getItem('mb:v1:recents'))).toBe('[]');

  await page.getByRole('button', { name: en['action.undo'] }).click();
  await expect(page.getByRole('status')).toHaveText('');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mb:v1:recents') || '[]'))).toHaveLength(1);
});

test('a route number in the app bar is a plate', async ({ page }) => {
  await page.goto('./#/route/45f');
  const appBarPlate = page.getByRole('banner').getByRole('img', { name: 'Bus 45F' });
  await expect(appBarPlate).toHaveText('45F');
  await expect(page.getByRole('heading', { level: 1, name: 'Bus 45F' })).toBeVisible();
  await expect(page).toHaveTitle('45F · Mangalore Bus');
});

test.describe('evidence screenshots', () => {
  test.use({ geolocation: STATE_BANK_BUS_STAND, permissions: ['geolocation', 'notifications'] });

  test('every phone screen in light and dark, for docs/design (docs/DESIGN.md)', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'android-chromium', 'Screenshots are taken at Pixel 5 only');
    test.slow();
    await page.addInitScript(() =>
      localStorage.setItem(
        'mb:v1:recents',
        JSON.stringify([
          { kind: 'stop', id: 'kankanady', label: 'Kankanady' },
          { kind: 'route', id: '45f', label: '45F' },
          { kind: 'stop', id: 'surathkal', label: 'Surathkal' },
        ]),
      ),
    );
    const main = page.getByRole('main');
    const dialog = page.getByRole('dialog');
    const shot = (name: string) => evidence(page, testInfo, name);

    await context.clearPermissions();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('./');
      await expect(main.getByRole('region', { name: en['location.nearbyTitle'] })).toBeVisible();
      await shot(`nearby-location-${colorScheme}`);
    }
    await context.grantPermissions(['geolocation', 'notifications']);

    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const themed = (screen: string) => shot(`${screen}-${colorScheme}`);

      await page.goto('./');
      await expect(page.getByRole('heading', { level: 1, name: 'Mangalore Bus' })).toBeVisible();
      await expect(page.getByRole('search').getByRole('link')).toHaveCount(3);
      await expect(main.getByRole('list', { name: prefix('nearby.routesAt') })).toHaveCount(3);
      await expect(page.getByText(en['locating'])).toHaveCount(0);
      await themed('nearby');

      await page.getByRole('button', { name: en['search.hint'] }).click();
      await dialog.getByRole('searchbox', { name: en['search.hint'] }).fill('kank');
      await expect(dialog.getByRole('region', { name: en['search.recent'] }).getByRole('button', { name: /Kankanady/ })).toBeVisible();
      await themed('search');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      await page.goto('./#/plan');
      await expect(main.getByText(en['plan.pickTo'])).toBeVisible();
      await themed('plan');

      await page.goto(planUrl(STATE_BANK, KAIKAMBA));
      const option = main.getByRole('article').first();
      await expect(option).toBeVisible();
      await themed('plan-options');

      await option.getByRole('button', { name: en['trip.start'] }).click();
      await expect(page).toHaveURL(/#\/trip$/);
      const end = main.getByRole('button', { name: en['trip.end'] });
      await expect(end).toBeVisible();
      await stillMap(main);
      await themed('trip');
      await end.click();
      await expect(page).toHaveURL(/#\/plan\?/);
      const ended = page.getByRole('status').getByText(en['trip.ended']);
      await expect(ended).toBeVisible();
      await page.reload();
      await expect(ended).toHaveCount(0);

      await nav(page).getByRole('link', { name: en['nav.routes'] }).click();
      await expect(nav(page).getByRole('link', { name: en['nav.routes'] })).toHaveAttribute('aria-current', 'page');
      await expect(main.getByRole('link').first()).toBeVisible();
      await themed('routes');

      await page.goto('./#/route/45c');
      await expect(page.getByRole('heading', { level: 1, name: 'Bus 45C' })).toBeVisible();
      await themed('route');

      await main.getByRole('button', { name: en['map.show'] }).click();
      await expect(dialog.locator('canvas')).toBeVisible();
      await expect(dialog.getByRole('status')).toHaveCount(0, { timeout: 20_000 });
      await dialog.getByRole('button', { name: en['sheet.handle'] }).click();
      await page.screenshot({ path: testInfo.outputPath(`route-map-${colorScheme}.png`), animations: 'disabled' });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      await page.goto('./#/settings');
      await expect(page.getByRole('heading', { level: 1, name: en['nav.settings'] })).toBeVisible();
      await themed('settings');

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const last = page.locator('main section').last();
      await expect(last.getByRole('heading', { level: 2, name: en['settings.attribution'] })).toBeInViewport();
      const lastBox = await last.boundingBox();
      const navBox = await nav(page).boundingBox();
      expect(lastBox, 'last section box').not.toBeNull();
      expect(navBox, 'nav bar box').not.toBeNull();
      expect(lastBox!.y + lastBox!.height, 'last section ends above the nav bar').toBeLessThanOrEqual(navBox!.y);
    }
  });
});
