import { test, expect, type Page } from '@playwright/test';
import readExcelFile from 'read-excel-file/node';
import {
  mockDeliveries,
  mockInventory,
  mockPriceItems,
  mockUploadHistory,
  openApp,
  ref,
  signInAs,
  TEST_USER_ID,
  type CountRow,
  type Row,
  type UploadRow,
} from './helpers';

/**
 * Inventory › Invoices & sales: every invoice saved and every sales report used, by week, month,
 * quarter or year, with what each cost or brought in. The AI is mocked.
 */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, menu_price: 9 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31, menu_price: 10 },
];

const upload = (o: Partial<UploadRow>): UploadRow => ({
  id: Math.random().toString(36).slice(2),
  kind: 'invoice',
  doc_date: '2026-11-28',
  date_from: null,
  vendor: 'RNDC',
  file_name: '',
  total: 100,
  quantity: 4,
  lines: [{ name: 'Buffalo Trace', quantity: 4, price: 25, amount: 100 }],
  created_at: '2026-12-01T00:00:00Z',
  user_id: TEST_USER_ID,
  ...o,
});

async function signIn(page: Page, counts: CountRow[] = []) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
}

async function openTab(page: Page) {
  await page.getByTestId('view-inventory').click();
  await page.getByTestId('inventory-tab-uploads').click();
  await expect(page.getByTestId('uploads-history')).toBeVisible();
}

const period = (page: Page, label: string) => page.getByTestId('uploads-period').filter({ has: page.getByTestId('uploads-period-label').getByText(label, { exact: true }) });

test.describe('Invoices & sales', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('empty: says where invoices and sales reports come from', async ({ page }) => {
    await signIn(page);
    await mockUploadHistory(page, []);
    await openApp(page);
    await openTab(page);
    await expect(page.getByTestId('uploads-empty')).toContainText('Scan invoice');
  });

  test('by month, then week, quarter and year; each with what was bought and what sold', async ({ page }) => {
    const rows = [
      upload({ doc_date: '2026-10-06', vendor: 'Breakthru', total: 50, quantity: 2, lines: [{ name: 'Campari', quantity: 2, price: 25, amount: 50 }] }),
      upload({ doc_date: '2026-11-03', vendor: 'RNDC', total: 100 }),
      upload({ doc_date: '2026-11-28', vendor: 'Southern Glazer’s', total: 200, file_name: 'sg.pdf' }),
      upload({ kind: 'sales', doc_date: '2026-11-30', date_from: '2026-11-15', vendor: '', total: 1000, quantity: 100, file_name: 'pmix.csv', lines: [{ name: 'Old Fashioned', quantity: 100, price: 10, amount: 1000 }] }),
    ];
    await signIn(page);
    await mockUploadHistory(page, rows);
    await openApp(page);
    await openTab(page);

    // Monthly first: November has 2 invoices ($300) and a sales report ($1,000).
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Nov 2026', 'Oct 2026']);
    const nov = period(page, 'Nov 2026');
    await expect(nov.getByTestId('uploads-period-invoices')).toContainText('2 invoices');
    await expect(nov.getByTestId('uploads-period-invoices')).toContainText('$300.00');
    await expect(nov.getByTestId('uploads-period-sales')).toContainText('1 sales report');
    await expect(nov.getByTestId('uploads-period-sales')).toContainText('$1,000.00');
    await expect(nov.getByTestId('uploads-period-pct')).toHaveText('Purchases: 30.0% of sales');

    // Open a sales report: each drink with its line total.
    await nov.getByTestId('uploads-doc').filter({ hasText: 'Sales report' }).getByTestId('uploads-doc-toggle').click();
    await expect(nov.getByTestId('uploads-lines')).toContainText('Old Fashioned');
    await expect(nov.getByTestId('uploads-lines-total')).toHaveText('$1,000.00');

    await page.getByTestId('uploads-grain-week').click();
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Week of Nov 30, 2026', 'Week of Nov 23, 2026', 'Week of Nov 2, 2026', 'Week of Oct 5, 2026']);
    await page.getByTestId('uploads-grain-quarter').click();
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Q4 2026']);
    await expect(period(page, 'Q4 2026').getByTestId('uploads-period-invoices')).toContainText('$350.00');
    await page.getByTestId('uploads-grain-year').click();
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['2026']);

    // Invoices only.
    await page.getByTestId('uploads-show-invoice').click();
    await expect(page.getByTestId('uploads-doc')).toHaveCount(3);
    await expect(page.getByTestId('uploads-period-sales')).toHaveCount(0);

    // The download: by year, each invoice, and every invoice line with its line total.
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-uploads-xlsx').click()]);
    expect(file.suggestedFilename()).toMatch(/^shakewise-invoices-and-sales-year-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const book = await readExcelFile(await file.path());
    expect(book.map((s) => s.sheet)).toEqual(['Summary', 'By year', 'Invoices', 'Sales reports', 'Invoice lines']);
    const lines = book[4].data;
    expect(lines.at(-1)).toEqual(['Total', null, null, null, null, null, 350]);
  });

  test('earlier invoices and sales, from before the tab, are there and say where they came from', async ({ page }) => {
    const rows = [
      upload({ doc_date: '2026-12-09', vendor: 'Southern Glazer’s', source_key: 'deliveries:v:1765300000', total: 166.5 }),
      upload({ kind: 'sales', doc_date: '2026-12-02', date_from: '2026-11-25', vendor: '', source_key: 'count:abc', total: 320, lines: [{ name: 'Buffalo Trace', quantity: 20, price: 9, amount: 180 }] }),
    ];
    await signIn(page);
    await mockUploadHistory(page, rows);
    await openApp(page);
    await openTab(page);
    await expect(page.getByTestId('uploads-doc-name')).toHaveText(['Southern Glazer’s', 'Drinks sold on a count']);
    await expect(page.getByTestId('uploads-doc').first()).toContainText('from before this tab');
    const sold = page.getByTestId('uploads-doc').filter({ hasText: 'Drinks sold on a count' });
    await sold.getByTestId('uploads-doc-toggle').click();
    await expect(sold.getByTestId('uploads-earlier-note')).toContainText('the drinks sold on your count');
    await expect(sold.getByTestId('uploads-doc-total')).toHaveText('$320.00');
  });

  test('each invoice shows the date on it and when it was uploaded', async ({ page }) => {
    const rows = [
      upload({ vendor: 'RNDC', doc_date: '2026-11-28', invoice_date: '2026-11-28', created_at: '2026-12-14T19:58:00Z' }),
      upload({ vendor: 'Breakthru', doc_date: '2026-12-14', invoice_date: null, created_at: '2026-12-14T17:00:00Z' }),
      upload({ vendor: 'Winebow', doc_date: '2026-12-09', invoice_date: null, created_at: '2026-12-09T18:00:00Z', source_key: 'deliveries:v:1' }),
    ];
    await signIn(page);
    await mockUploadHistory(page, rows);
    await openApp(page);
    await openTab(page);
    const doc = (vendor: string) => page.getByTestId('uploads-doc').filter({ hasText: vendor });
    await expect(doc('RNDC').getByTestId('uploads-doc-invoice-date')).toHaveText('Nov 28, 2026');
    await expect(doc('RNDC').getByTestId('uploads-doc-dates')).toContainText('Uploaded');
    await expect(doc('RNDC').getByTestId('uploads-doc-uploaded')).toHaveText(/^Dec 14, 2026, \d{1,2}:58 (AM|PM)$/);
    // None read: says so, and that it's filed under the upload day.
    await expect(doc('Breakthru').getByTestId('uploads-doc-invoice-date')).toHaveText('none read');
    await doc('Breakthru').getByTestId('uploads-doc-toggle').click();
    await expect(doc('Breakthru').getByTestId('uploads-no-date-note')).toBeVisible();
    // From before the tab: the printed date wasn't kept; "Saved" rather than "Uploaded".
    await expect(doc('Winebow').getByTestId('uploads-doc-invoice-date')).toHaveText('not kept');
    await expect(doc('Winebow').getByTestId('uploads-doc-dates')).toContainText('Saved');
  });

  test('no date read on an invoice: the review says so, and a date put in is the one kept', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await mockDeliveries(page, []);
    const posted = await mockUploadHistory(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await page.route('**/api/invoices/read', (route) =>
      route.fulfill({
        json: {
          vendor: 'RNDC',
          invoiceDate: '',
          lines: [{ id: 'l1', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, units_per_case: null, cost: 27, quantity: 2, note: '', include: true }],
        },
      }),
    );
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-file').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await expect(page.getByTestId('invoice-no-date')).toBeVisible();
    await expect(page.getByTestId('invoice-invoice-date')).toHaveValue('');
    await page.getByTestId('invoice-invoice-date').fill('2026-12-01');
    await expect(page.getByTestId('invoice-no-date')).toHaveCount(0);
    await page.getByTestId('invoice-save').click();
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0]).toMatchObject({ doc_date: '2026-12-01', invoice_date: '2026-12-01', vendor: 'RNDC', total: 54 });
  });

  test('the date on a past invoice can be fixed; it moves to that month', async ({ page }) => {
    const rows = [
      upload({ id: 'sg', vendor: 'Southern Glazer’s', doc_date: '2026-12-14', invoice_date: null, created_at: '2026-12-14T19:58:00Z', source_key: 'deliveries:v:1', total: 700 }),
      upload({ id: 'rndc', vendor: 'RNDC', doc_date: '2026-12-02', invoice_date: '2026-12-02', total: 100 }),
    ];
    await signIn(page);
    await mockUploadHistory(page, rows);
    await openApp(page);
    await openTab(page);
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Dec 2026']);

    const sg = page.getByTestId('uploads-doc').filter({ hasText: 'Southern Glazer’s' });
    await sg.getByTestId('uploads-doc-toggle').click();
    await expect(sg.getByTestId('uploads-date-editor')).toContainText('Add the invoice date');
    await sg.getByTestId('uploads-date-input').fill('2026-11-28');
    await sg.getByTestId('uploads-date-save').click();

    // Refiled under November, with its new date, still open.
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Dec 2026', 'Nov 2026']);
    await expect(period(page, 'Nov 2026').getByTestId('uploads-doc-invoice-date')).toHaveText('Nov 28, 2026');
    await expect(period(page, 'Nov 2026').getByTestId('uploads-period-invoices')).toContainText('$700.00');
    expect(rows.find((r) => r.id === 'sg')).toMatchObject({ invoice_date: '2026-11-28', doc_date: '2026-11-28' });
    await expect(sg.getByTestId('uploads-date-editor')).toContainText('Change the invoice date');
    await expect(sg.getByTestId('uploads-date-save')).toHaveCount(0);

    // Cleared: back under the day it was uploaded.
    await sg.getByTestId('uploads-date-input').fill('');
    await sg.getByTestId('uploads-date-save').click();
    await expect(page.getByTestId('uploads-period-label')).toHaveText(['Dec 2026']);
    await expect(sg.getByTestId('uploads-doc-invoice-date')).toHaveText('not kept');
  });

  test('a date the database refuses says why', async ({ page }) => {
    await signIn(page);
    await mockUploadHistory(page, [upload({ id: 'x', vendor: 'RNDC' })]);
    await page.route(`https://${ref}.supabase.co/rest/v1/upload_history?id=*`, (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 400, json: { message: "That date can't be right: pick the date printed on the invoice." } })
        : route.fallback(),
    );
    await openApp(page);
    await openTab(page);
    await page.getByTestId('uploads-doc-toggle').click();
    await page.getByTestId('uploads-date-input').fill('2026-01-02');
    await page.getByTestId('uploads-date-save').click();
    await expect(page.getByTestId('uploads-date-error')).toContainText('pick the date printed on the invoice');
  });

  test('removing one takes it off the list only', async ({ page }) => {
    const rows = [upload({ vendor: 'RNDC' }), upload({ vendor: 'Breakthru', doc_date: '2026-11-20' })];
    await signIn(page);
    await mockUploadHistory(page, rows);
    await openApp(page);
    await openTab(page);
    const rndc = page.getByTestId('uploads-doc').filter({ hasText: 'RNDC' });
    await rndc.getByTestId('uploads-doc-toggle').click();
    await rndc.getByTestId('uploads-doc-delete').click();
    await expect(page.getByTestId('uploads-doc')).toHaveCount(1);
    expect(rows.map((r) => r.vendor)).toEqual(['Breakthru']);
  });

  test('a sales report used on a count is filed with its dates and what it sold for', async ({ page }) => {
    const counts: CountRow[] = [
      { id: 'a', counted_at: '2026-11-15T17:00:00.000Z', note: '', lines: [], sales: [] },
      { id: 'b', counted_at: '2026-11-30T17:00:00.000Z', note: '', lines: [], sales: [] },
    ];
    await signIn(page, counts);
    const rows: UploadRow[] = [];
    const posted = await mockUploadHistory(page, rows);
    await page.route('**/api/sales/read', (r) =>
      r.fulfill({ json: { from: '2026-11-15', to: '2026-11-30', lines: [{ name: 'BT NEAT', sold: 30, match: 'item:bt', note: '' }] } }),
    );
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await page
      .getByTestId('sales-any-period')
      .getByTestId('sales-upload-file')
      .setInputFiles({ name: 'product-mix.csv', mimeType: 'text/csv', buffer: Buffer.from('Item,Qty Sold\nBT NEAT,30\n') });
    await page.getByTestId('sales-review-apply').click();

    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0]).toMatchObject({
      kind: 'sales',
      doc_date: '2026-11-30',
      date_from: '2026-11-15',
      file_name: 'product-mix.csv',
      total: 270, // 30 × $9 menu price
      quantity: 30,
      lines: [{ name: 'Buffalo Trace', quantity: 30, price: 9, amount: 270 }],
    });

    await page.getByTestId('inventory-tab-uploads').click();
    await expect(page.getByTestId('uploads-doc-total')).toHaveText('$270.00');
    // Back on Counts, it's as it was.
    await page.getByTestId('inventory-tab-counts').click();
    await expect(page.getByTestId('sales-any-period')).toBeVisible();
  });

  test('a saved invoice is filed under the date on it, with each line total', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await mockDeliveries(page, []);
    const posted = await mockUploadHistory(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await page.route('**/api/invoices/read', (route) =>
      route.fulfill({
        json: {
          vendor: 'Southern Glazer’s',
          invoiceDate: '11/28/2026',
          lines: [
            { id: 'l1', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, units_per_case: null, cost: 27.75, quantity: 6, note: '', include: true },
            { id: 'l2', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, units_per_case: null, cost: 31, quantity: 2, note: '', include: true },
          ],
        },
      }),
    );
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-file').setInputFiles({ name: 'inv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    // The review shows the date on the invoice and the day it's being uploaded.
    await expect(page.getByTestId('invoice-invoice-date')).toHaveValue('2026-11-28');
    await expect(page.getByTestId('invoice-uploaded-date')).toHaveText(new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }));
    await expect(page.getByTestId('invoice-no-date')).toHaveCount(0);
    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toBeVisible();

    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0]).toMatchObject({
      kind: 'invoice',
      doc_date: '2026-11-28',
      invoice_date: '2026-11-28',
      vendor: 'Southern Glazer’s',
      file_name: 'inv.pdf',
      total: 228.5, // 6 × $27.75 + 2 × $31
      quantity: 8,
    });
  });
});
