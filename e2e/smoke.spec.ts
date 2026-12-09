import { expect, test } from '@playwright/test';

test('app shell loads', async ({ page }) => {
  await page.goto('./');
  await expect(page).toHaveTitle('Mangalore Bus: city bus routes, stops & timings');
});
