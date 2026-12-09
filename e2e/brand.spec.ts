import { expect, test, type Locator, type Page } from '@playwright/test';
import { DESKTOP, en, evidence } from './helpers';

const SCHEMES = ['light', 'dark'] as const;
const BAR_HEIGHT = 64;

async function expectTileEdge(page: Page, field: Locator) {
  const bar = page.getByRole('banner');
  await expect(bar.getByRole('heading', { level: 1, name: 'Mangalore Bus' })).toBeVisible();
  expect((await bar.boundingBox())!.height, 'the app bar keeps its height').toBe(BAR_HEIGHT);
  const edge = await field.evaluate((el) => {
    const after = getComputedStyle(el, '::after');
    return {
      position: after.position,
      height: after.height,
      mask: after.getPropertyValue('mask-image') || after.getPropertyValue('-webkit-mask-image'),
      colour: after.backgroundColor,
      field: getComputedStyle(el).backgroundColor,
    };
  });
  expect(edge.position, 'the scallops hang outside the layout').toBe('absolute');
  expect(edge.height).toBe('8px');
  expect(edge.mask).toMatch(/radial-gradient/);
  expect(edge.colour).toBe(edge.field);
}

async function expectBarClearOfField(page: Page) {
  const scallops = await page.getByRole('banner').evaluate((el) => getComputedStyle(el, '::after').content);
  expect(scallops, 'no scallops over the search bar when a field follows the bar').toBe('none');
}

const topField = (page: Page) => page.locator('.top-field');
const searchBar = (scope: Page | Locator) => scope.getByRole('button', { name: en['search.hint'] });

test.describe('phone', () => {
  for (const colorScheme of SCHEMES) {
    test(`the app bar ends in tile scallops, ${colorScheme} (#195)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('./');
      await expect(searchBar(topField(page))).toBeVisible();
      await expectTileEdge(page, topField(page));
      await expectBarClearOfField(page);
      await evidence(page, test.info(), `app-bar-nearby-${colorScheme}`);

      await page.goto('./#/routes');
      await expectTileEdge(page, page.getByRole('banner'));
      await evidence(page, test.info(), `app-bar-routes-${colorScheme}`);
    });
  }
});

for (const colorScheme of SCHEMES) {
  test(`the iPhone splash is the bus on the brand field, ${colorScheme} (#235)`, async ({ page }) => {
    await page.goto('./');
    const link = page.locator(`link[rel="apple-touch-startup-image"][href$="splash/1179x2556-${colorScheme}.png"]`);
    await expect(link).toHaveAttribute('media', new RegExp(`\\(device-width: 393px\\).*\\(prefers-color-scheme: ${colorScheme}\\)`));
    await page.goto(`./splash/1179x2556-${colorScheme}.png`);
    await expect(page.locator('img')).toHaveJSProperty('naturalWidth', 1179);
    await evidence(page, test.info(), `splash-${colorScheme}`);
  });
}

test.describe('desktop', () => {
  test.use(DESKTOP);

  for (const colorScheme of SCHEMES) {
    test(`the rail's yellow field ends in tile scallops, ${colorScheme} (#195)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('./');
      await expect(searchBar(topField(page))).toBeVisible();
      await expectTileEdge(page, topField(page));
      await expectBarClearOfField(page);
      await evidence(page, test.info(), `app-bar-desktop-${colorScheme}`);
    });
  }
});
