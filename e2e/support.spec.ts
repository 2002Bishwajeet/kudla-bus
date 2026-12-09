import { expect, test, type Page } from '@playwright/test';
import { DESKTOP, evidenceBoth, read } from './helpers';

const UPI_LINK = 'upi://pay?pa=bishwajeet.techmaster@okhdfcbank&pn=Mangalore%20Bus&cu=INR&tn=Support%20Mangalore%20Bus';

const en = read<Record<string, string>>('src/i18n/support/en.json');
const support = (page: Page) => page.locator('section.support');

test('phone: Settings → About offers Support with UPI, the UPI ID with Copy, and the sponsor links (#239)', async ({ page }, testInfo) => {
  await page.goto('./#/settings');
  const box = support(page);
  await expect(box.getByRole('heading', { name: en['support.title'] })).toBeVisible();
  await expect(box.getByRole('link', { name: en['support.upi'] })).toHaveAttribute('href', UPI_LINK);
  await expect(box.getByText('bishwajeet.techmaster@okhdfcbank', { exact: true })).toBeVisible();
  await expect(box.getByRole('button', { name: en['support.copy'] })).toBeVisible();
  await expect(box.getByRole('link', { name: en['support.sponsor'] })).toHaveAttribute('href', 'https://github.com/sponsors/2002Bishwajeet');
  await expect(box.getByRole('link', { name: en['support.coffee'] })).toHaveAttribute('href', 'https://buymeacoffee.com/biswa20p');
  await expect(box.getByRole('img')).toHaveCount(0);
  await evidenceBoth(page, testInfo, 'support-phone');
});

test.describe('desktop', () => {
  test.use(DESKTOP);

  test('desktop: Settings → About shows the UPI QR at 180 px with its caption (#239)', async ({ page }, testInfo) => {
    await page.goto('./#/settings');
    const qr = support(page).getByRole('img', { name: en['support.qr'] });
    await expect(qr).toBeVisible();
    await expect(qr).toHaveJSProperty('complete', true);
    expect(await qr.evaluate((img: HTMLImageElement) => [img.naturalWidth > 0, img.width])).toEqual([true, 180]);
    await expect(support(page).getByText(en['support.scan'])).toBeVisible();
    await expect(support(page).getByRole('link', { name: en['support.upi'] })).toHaveCount(0);
    await evidenceBoth(page, testInfo, 'support-desktop');
  });
});
