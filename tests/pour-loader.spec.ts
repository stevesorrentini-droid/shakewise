import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/** While a file uploads and is read, a pint glass pours. With reduce motion on, it holds still. */

const bar = (): Row[] => [{ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27 }];

/** An invoice read that waits until `release()` is called. */
async function slowInvoice(page: Page) {
  let release = () => {};
  const done = new Promise<void>((r) => (release = r));
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions,deliveries,upload_history}**`, (r) => r.fulfill({ json: [] }));
  await page.route('**/api/invoices/read', async (route) => {
    await done;
    await route.fulfill({ json: { vendor: 'RNDC', invoiceDate: '', lines: [] } });
  });
  return () => release();
}

test.describe('The pour while it reads', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('scanning an invoice: the glass pours, with what is happening, until the read is done', async ({ page }) => {
    const release = await slowInvoice(page);
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-file').setInputFiles({ name: 'inv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });

    const reading = page.getByTestId('invoice-reading');
    await expect(reading.getByTestId('pour-loader')).toBeVisible();
    await expect(reading.getByRole('status')).toContainText('Reading your invoice…');
    // It's moving: the beer's level is animated.
    expect(await reading.locator('.pour-level').evaluate((el) => getComputedStyle(el).animationName)).toBe('pour-level');
    release();
    await expect(page.getByTestId('pour-loader')).toHaveCount(0);
  });

  test('with reduce motion on, the glass holds still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const release = await slowInvoice(page);
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-file').setInputFiles({ name: 'inv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    const level = page.getByTestId('invoice-reading').locator('.pour-level');
    await expect(level).toBeVisible();
    expect(await level.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    release();
  });

  test('a sales report: a small glass pours beside the button', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await mockInventory(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    let release = () => {};
    const done = new Promise<void>((r) => (release = r));
    await page.route('**/api/sales/read', async (route) => {
      await done;
      await route.fulfill({ json: { from: '', to: '', lines: [] } });
    });
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('sales-upload-file').first().setInputFiles({ name: 'pmix.csv', mimeType: 'text/csv', buffer: Buffer.from('Item,Qty\nBT,1\n') });
    await expect(page.getByTestId('sales-reading')).toContainText('Reading your report…');
    await expect(page.getByTestId('sales-reading').getByTestId('pour-loader')).toBeVisible();
    release();
    await expect(page.getByTestId('sales-reading')).toHaveCount(0);
  });
});
