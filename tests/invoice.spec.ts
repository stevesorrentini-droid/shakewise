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

    await expect(page.getByTestId('invoice-review')).toContainText('Southern Glazer’s · 5 lines');
    // The date on the invoice has its own field (to fix if misread), beside the day it's uploaded.
    await expect(page.getByTestId('invoice-invoice-date')).toHaveValue('2026-11-28');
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

  test('a similar name at a very different price asks before overwriting your bottle', async ({ page }) => {
    const rows: Row[] = [{ id: 'j', name: 'Jameson', category: 'spirit', type: 'Irish', format: 'bottle', size_ml: 750, cost: 27, menu_price: 10 }];
    await setup(page, rows, {
      json: { vendor: 'RNDC', invoiceDate: '', lines: [{ ...READ.lines[0], id: 'j1', name: 'Jameson Black Barrel', type: 'Irish', cost: 38 }] },
    });
    await page.getByTestId('invoice-file').setInputFiles(PDF);

    const jbb = line(page, 'Jameson Black Barrel');
    await expect(jbb.getByTestId('invoice-line-match')).toHaveText('New bottle');
    await expect(jbb.getByTestId('invoice-line-use-match')).toHaveText('Is this your Jameson ($27.00)? Update it instead');

    // It is a different bottle: saving adds it and leaves your Jameson alone.
    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toHaveText('Saved 1 to your price list: 1 new.');
    expect(rows.find((r) => r.id === 'j')).toMatchObject({ name: 'Jameson', cost: 27 });
    expect(rows.find((r) => r.name === 'Jameson Black Barrel')).toMatchObject({ cost: 38 });
  });

  test('you can say a similar name is your bottle, or that it isn\'t', async ({ page }) => {
    const rows: Row[] = [
      { id: 'j', name: 'Jameson', category: 'spirit', type: 'Irish', format: 'bottle', size_ml: 750, cost: 27, menu_price: 10 },
      { id: 't', name: "Tito's", category: 'spirit', type: 'Vodka', format: 'bottle', size_ml: 750, cost: 20, menu_price: 8 },
    ];
    await setup(page, rows, {
      json: {
        vendor: '', invoiceDate: '',
        lines: [
          { ...READ.lines[0], id: 'a', name: 'Jameson Irish Whiskey Gold', cost: 40 },
          { ...READ.lines[0], id: 'b', name: "Tito's Handmade Vodka", cost: 21 },
        ],
      },
    });
    await page.getByTestId('invoice-file').setInputFiles(PDF);

    await line(page, 'Jameson Irish Whiskey Gold').getByTestId('invoice-line-use-match').click();
    await expect(line(page, 'Jameson Irish Whiskey Gold').getByTestId('invoice-line-match')).toHaveText('Updates your Jameson: $27.00 → $40.00');

    // Tito's was matched by its similar name and close price; here it's actually a different bottle.
    const titos = line(page, "Tito's Handmade Vodka");
    await expect(titos.getByTestId('invoice-line-match')).toHaveText("Updates your Tito's: $20.00 → $21.00");
    await titos.getByTestId('invoice-line-not-match').click();
    await expect(titos.getByTestId('invoice-line-match')).toHaveText('New bottle');

    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toHaveText('Saved 2 to your price list: 1 new, 1 price update.');
    expect(rows.find((r) => r.id === 'j')?.cost).toBe(40);
    expect(rows.find((r) => r.id === 't')?.cost).toBe(20);
  });

  test('credits, free goods, a case with no count and a repeated line start unticked, with the reason', async ({ page }) => {
    // What the server sends after cleanInvoice(), for lines the AI read like this.
    const { cleanInvoice } = await import('../src/lib/invoice');
    const base = { category: 'spirit', type: 'Bourbon', size_ml: 750, format: 'bottle', units_per_case: null, quantity: 1, note: null };
    const read = cleanInvoice({
      vendor: 'Breakthru', invoice_date: '',
      lines: [
        { ...base, name: 'Buffalo Trace', price: 28 },
        { ...base, name: 'Buffalo Trace', price: 0 },
        { ...base, name: 'Buffalo Trace', price: '(28.00)' },
        { ...base, name: 'Buffalo Trace', price: 27 },
        { ...base, name: 'Kim Crawford', category: 'wine', type: 'White', format: 'case', price: 144 },
      ],
    });
    await setup(page, [], { json: read });
    await page.getByTestId('invoice-file').setInputFiles(PDF);

    const lines = page.getByTestId('invoice-line');
    await expect(lines).toHaveCount(5);
    await expect(page.getByTestId('invoice-line-include')).toHaveCount(5);
    const ticked = await page.getByTestId('invoice-line-include').evaluateAll((boxes) => boxes.map((b) => (b as HTMLInputElement).checked));
    expect(ticked).toEqual([true, false, false, false, false]);
    await expect(lines.nth(1).getByTestId('invoice-line-note')).toHaveText('Check: No charge (free goods or a promo). Not saved.');
    await expect(lines.nth(2).getByTestId('invoice-line-note')).toHaveText('Check: Credit or return. Not saved.');
    await expect(lines.nth(3).getByTestId('invoice-line-note')).toHaveText('Check: Same bottle as line 1; only one is saved. Tick this one instead to use its price.');
    await expect(lines.nth(4).getByTestId('invoice-line-note')).toHaveText('Check: $144.00 is the case price. Enter the price of one bottle.');
    await expect(page.getByTestId('invoice-save')).toHaveText('Save 1 to my price list');
  });

  test('losing the connection while reading says so in plain words', async ({ page }) => {
    await setup(page, []);
    await page.unroute('**/api/invoices/read');
    await page.route('**/api/invoices/read', (route) => route.abort('internetdisconnected'));
    await page.getByTestId('invoice-file').setInputFiles(PDF);
    await expect(page.getByTestId('invoice-error')).toHaveText('No connection, so the invoice wasn’t read. Check your internet and try again.');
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
    await expect(page.getByTestId('invoice-line-error')).toHaveText('Enter the size.');
    expect(rows).toHaveLength(3); // the other three were saved
  });

  test('a photo is shrunk to a JPEG in the browser before upload', async ({ page }) => {
    const sent = await setup(page, myList());
    await page.getByTestId('invoice-file').setInputFiles(PNG);

    await expect(page.getByTestId('invoice-review')).toBeVisible();
    expect(sent[0].contentType).toContain('multipart/form-data');
    expect(sent[0].body?.toString('latin1')).toContain('Content-Type: image/jpeg');
  });

  test('a PDF over 4 MB goes straight to Storage (Vercel takes 4.5 MB per request), then is read as usual', async ({ page }) => {
    // Count the file bytes the app hands to fetch for a Storage upload. WebKit on Linux doesn't
    // pass a multipart file part through to Playwright (postDataBuffer() held 289 bytes of a 6 MB
    // upload), so the size is read in the page, where every browser sees the same Blob.
    await page.addInitScript(() => {
      const seen: number[] = [];
      (window as unknown as { storageUploadBytes: number[] }).storageUploadBytes = seen;
      const realFetch = window.fetch.bind(window);
      window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes('/storage/v1/object/uploads/')) {
          const body = init?.body;
          let bytes = 0;
          if (body instanceof Blob) bytes = body.size;
          else if (body instanceof FormData) for (const [, value] of body.entries()) if (value instanceof Blob) bytes += value.size;
          seen.push(bytes);
        }
        return realFetch(input, init);
      };
    });
    const sent = await setup(page, myList());
    const stored: { path: string; type: string }[] = [];
    await page.route(`https://${ref}.supabase.co/storage/v1/object/uploads/**`, (route) => {
      const req = route.request();
      stored.push({
        path: decodeURIComponent(new URL(req.url()).pathname.replace('/storage/v1/object/uploads/', '')),
        type: req.headers()['content-type'] ?? '',
      });
      return route.fulfill({ json: { Key: 'uploads/x', Id: 'x' } });
    });
    await page.getByTestId('invoice-file').setInputFiles({ ...PDF, buffer: Buffer.alloc(6 * 1024 * 1024, 1) });

    await expect(page.getByTestId('invoice-review')).toContainText('Southern Glazer’s');
    expect(stored).toHaveLength(1);
    expect(stored[0].path).toMatch(/^00000000-0000-0000-0000-000000000001\/[0-9a-f-]{36}\.pdf$/);
    // The whole 6 MB file went to Storage, in one upload.
    expect(await page.evaluate(() => (window as unknown as { storageUploadBytes: number[] }).storageUploadBytes)).toEqual([6 * 1024 * 1024]);
    // The read request carries only where the file is, not the file.
    const body = sent[0].body?.toString('latin1') ?? '';
    expect(body).toContain('name="upload"');
    expect(body).toContain(stored[0].path);
    expect(body).not.toContain('name="file"');
    expect(sent[0].body!.length).toBeLessThan(10_000);
  });

  test('a PDF under 4 MB still goes with the request, no Storage', async ({ page }) => {
    const sent = await setup(page, myList());
    let storage = 0;
    await page.route(`https://${ref}.supabase.co/storage/**`, (route) => {
      storage++;
      return route.fulfill({ json: {} });
    });
    await page.getByTestId('invoice-file').setInputFiles({ ...PDF, buffer: Buffer.alloc(3 * 1024 * 1024, 1) });
    await expect(page.getByTestId('invoice-review')).toBeVisible();
    expect(sent[0].body?.toString('latin1')).toContain('name="file"');
    expect(storage).toBe(0);
  });

  test('a PDF over 20 MB is stopped before upload', async ({ page }) => {
    const sent = await setup(page, myList());
    await page.getByTestId('invoice-file').setInputFiles({ ...PDF, buffer: Buffer.alloc(20 * 1024 * 1024 + 1, 1) });

    await expect(page.getByTestId('invoice-error')).toHaveText('That PDF is over 20 MB. Try fewer pages, or a photo of each page.');
    expect(sent).toHaveLength(0);
  });

  test("if the big file can't be uploaded, it says so and nothing is read", async ({ page }) => {
    const sent = await setup(page, myList());
    await page.route(`https://${ref}.supabase.co/storage/v1/object/uploads/**`, (route) => route.abort('internetdisconnected'));
    await page.getByTestId('invoice-file').setInputFiles({ ...PDF, buffer: Buffer.alloc(5 * 1024 * 1024, 1) });
    await expect(page.getByTestId('invoice-error')).toHaveText("Couldn't upload that file. Check your connection and try again.");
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

  test('signed out, Scan an invoice opens and asks for an email first (reading costs AI time)', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await expect(page.getByTestId('invoice-signed-out')).toContainText('Sign in to scan invoices.');
    await expect(page.getByTestId('invoice-sign-in-email')).toBeFocused();
    await expect(page.getByTestId('invoice-file')).toHaveCount(0);
  });
  test('reading an invoice requires signing in', async ({ request }) => {
    const res = await request.post('/api/invoices/read', { multipart: { file: PDF } });
    expect([401, 503]).toContain(res.status()); // 503 until the AI key is added
    expect((await res.json()).error).toBeTruthy();
  });
});
