import { test, expect, type Page } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/**
 * Scan an invoice, tested without calling the AI: /api/invoices/read is answered by a mock
 * that returns what Claude would read off a typical distributor invoice.
 */

const READ = {
  vendor: 'Southern Glazer’s',
  invoiceDate: '11/28/2026',
  lines: [
    { id: 'l1', name: 'Buffalo Trace Bourbon', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, units_per_case: null, cost: 27.75, quantity: 6, note: '', include: true },
    { id: 'l2', name: "Tito's Handmade Vodka", category: 'spirit', type: 'Vodka', format: 'bottle', size_ml: 1750, units_per_case: null, cost: 32.5, quantity: 3, note: '', include: true },
    { id: 'l3', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28, quantity: 2, note: '', include: true },
    { id: 'l4', name: 'Fuel surcharge', category: 'other', type: '', format: 'bottle', size_ml: null, units_per_case: null, cost: 5, quantity: 1, note: '', include: false },
    { id: 'l5', name: 'Hendrick’s Gin', category: 'spirit', type: 'Gin', format: 'bottle', size_ml: null, units_per_case: null, cost: 38, quantity: 1, note: 'size not shown', include: false },
  ],
};

const PDF = { name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fake invoice') };
// A real 1×1 PNG, so the photo path (shrink to JPEG in the browser) runs for real.
const PNG = {
  name: 'invoice.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
};

async function setup(page: Page, rows: Row[], reply: { status?: number; json: unknown } = { json: READ }) {
  const sent: { contentType: string; body: Buffer | null }[] = [];
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, rows);
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  );
  await page.route('**/api/invoices/read', (route) => {
    sent.push({ contentType: route.request().headers()['content-type'] ?? '', body: route.request().postDataBuffer() });
    return route.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  await openApp(page);
  await page.getByTestId('invoice-open').click();
  return sent;
}

const line = (page: Page, name: string) => page.getByTestId('invoice-line').filter({ has: page.locator(`input[value="${name}"]`) });

test.describe('Scan an invoice', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const myList = (): Row[] => [
    { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, menu_price: 9 },
  ];

  test('price changes and new bottles are shown for review, then saved', async ({ page }) => {
    const rows = myList();
    await setup(page, rows);
    await page.getByTestId('invoice-file').setInputFiles(PDF);

    await expect(page.getByTestId('invoice-review')).toContainText('Southern Glazer’s · 11/28/2026 · 5 lines');
    await expect(line(page, 'Buffalo Trace Bourbon').getByTestId('invoice-line-match')).toHaveText(
      'Updates your Buffalo Trace: $26.50 → $27.75',
    );
    await expect(line(page, "Tito's Handmade Vodka").getByTestId('invoice-line-match')).toHaveText('New bottle');
    await expect(line(page, 'Fuel surcharge').getByTestId('invoice-line-include')).not.toBeChecked();
    await expect(line(page, 'Hendrick’s Gin').getByTestId('invoice-line-note')).toHaveText('Check: size not shown');
    await expect(page.getByTestId('invoice-save')).toHaveText('Save 3 to my price list');

    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toHaveText('Saved 3 to your price list: 2 new, 1 price update.');

    // The update keeps your name and menu price; the new bottles are added as read.
    expect(rows.find((r) => r.id === 'bt')).toMatchObject({ name: 'Buffalo Trace', cost: 27.75, menu_price: 9 });
    expect(rows.find((r) => r.name === "Tito's Handmade Vodka")).toMatchObject({ size_ml: 1750, cost: 32.5 });
    expect(rows.find((r) => r.name === 'Miller Lite')).toMatchObject({ format: 'case', units_per_case: 24, cost: 28 });
    expect(rows).toHaveLength(3);
  });

  test('what you fix in the review is what gets saved', async ({ page }) => {
    const rows = myList();
    await setup(page, rows);
    await page.getByTestId('invoice-file').setInputFiles(PDF);

    await line(page, "Tito's Handmade Vodka").getByTestId('invoice-line-price').fill('29.99');
    await line(page, 'Miller Lite').getByTestId('invoice-line-include').uncheck();
    await line(page, 'Buffalo Trace Bourbon').getByTestId('invoice-line-include').uncheck();
    await page.getByTestId('invoice-save').click();

    await expect(page.getByTestId('invoice-summary')).toHaveText('Saved 1 to your price list: 1 new.');
    expect(rows.find((r) => r.name === "Tito's Handmade Vodka")?.cost).toBe(29.99);
    expect(rows.find((r) => r.id === 'bt')?.cost).toBe(26.5);
  });

  test('a line that still needs a size stays open with the reason', async ({ page }) => {
    const rows = myList();
    await setup(page, rows);
    await page.getByTestId('invoice-file').setInputFiles(PDF);
    await line(page, 'Hendrick’s Gin').getByTestId('invoice-line-include').check();
    await page.getByTestId('invoice-save').click();

    await expect(page.getByTestId('invoice-line')).toHaveCount(1);
    await expect(page.getByTestId('invoice-line-error')).toHaveText('Size must be more than zero.');
    expect(rows).toHaveLength(3); // the other three were saved
  });

  test('a photo is shrunk to a JPEG in the browser before upload', async ({ page }) => {
    const sent = await setup(page, myList());
    await page.getByTestId('invoice-file').setInputFiles(PNG);

    await expect(page.getByTestId('invoice-review')).toBeVisible();
    expect(sent[0].contentType).toContain('multipart/form-data');
    expect(sent[0].body?.toString('latin1')).toContain('Content-Type: image/jpeg');
  });

  test('a PDF over 4 MB is stopped before upload', async ({ page }) => {
    const sent = await setup(page, myList());
    await page.getByTestId('invoice-file').setInputFiles({ ...PDF, buffer: Buffer.alloc(4 * 1024 * 1024 + 1, 1) });

    await expect(page.getByTestId('invoice-error')).toHaveText('That PDF is over 4 MB. Try a smaller one, or a photo of each page.');
    expect(sent).toHaveLength(0);
  });

  test("the server's reason is shown when an invoice can't be read", async ({ page }) => {
    await setup(page, myList(), {
      status: 502,
      json: { error: "Couldn't read that invoice. Try a clearer, flatter photo, or the PDF." },
    });
    await page.getByTestId('invoice-file').setInputFiles(PDF);
    await expect(page.getByTestId('invoice-error')).toHaveText(
      "Couldn't read that invoice. Try a clearer, flatter photo, or the PDF.",
    );
  });

  test('the scan button only shows when signed in', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('invoice-open')).toHaveCount(0);
  });
});

test.describe('Invoice API safety', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'API checks run once');

  test('reading an invoice requires signing in', async ({ request }) => {
    const res = await request.post('/api/invoices/read', { multipart: { file: PDF } });
    expect([401, 503]).toContain(res.status()); // 503 until the AI key is added
    expect((await res.json()).error).toBeTruthy();
  });
});
