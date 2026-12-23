import { test, expect, type Download, type Page } from '@playwright/test';
import { readFile } from 'fs/promises';
import readExcelFile from 'read-excel-file/node';
import { mockEmptyTables, TEST_VENUE, mockInventory, mockPriceItems, openApp, ref, searwiseUrl, signInAs, type CountRow, type Row } from './helpers';

/** Downloading inventory and the menu as PDF or Excel: a Pro feature, free during the beta. */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, par: 3, menu_price: 12 },
  { id: 'ml', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28, menu_price: 6 },
];

const lastWeek: CountRow = {
  id: 'prev',
  counted_at: '2026-11-24T17:00:00.000Z',
  note: '',
  lines: [{ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full: 3, partial: 0, received: 0 }],
  sales: [],
};

async function setUp(page: Page, opts: { billing?: boolean; subscription?: unknown[]; counts?: CountRow[] } = {}) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, opts.counts ?? []);
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (r) => r.fulfill({ json: [] }));
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: opts.subscription ?? [] }));
  await openApp(page, opts.billing ? '/?billing=preview' : '/');
}

const bytes = async (d: Download) => readFile((await d.path())!);
const sheetsOf = async (d: Download) => readExcelFile(await bytes(d));

test.describe('Exports', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a count downloads as a PDF with the order list and variance in it', async ({ page }) => {
    await setUp(page, { counts: [lastWeek] });
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('inventory-start').click();
    await page.locator('[data-testid="count-row"][data-item="Buffalo Trace"]').getByTestId('count-full').fill('1');
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('count-results')).toBeVisible();

    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-inventory').getByTestId('export-pdf').click()]);
    expect(pdf.suggestedFilename()).toMatch(/^shakewise-inventory-\d{4}-\d{2}-\d{2}\.pdf$/);
    const text = (await bytes(pdf)).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    for (const s of ['Inventory', 'Order list', 'Usage and variance', 'Buffalo Trace']) expect(text, s).toContain(s);
  });

  test('a count downloads as an Excel workbook, one sheet per section, numbers as numbers', async ({ page }) => {
    await setUp(page, { counts: [lastWeek] });
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('inventory-start').click();
    await page.locator('[data-testid="count-row"][data-item="Buffalo Trace"]').getByTestId('count-full').fill('1');
    await page.locator('[data-testid="count-row"][data-item="Miller Lite"]').getByTestId('count-full').fill('2');
    await page.getByTestId('count-save').click();

    const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-inventory').getByTestId('export-xlsx').click()]);
    expect(xlsx.suggestedFilename()).toMatch(/^shakewise-inventory-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const book = await sheetsOf(xlsx);
    expect(book.map((s) => s.sheet)).toEqual(['Summary', 'Count', 'Value by category', 'Order list', 'Usage and variance', 'Drinks sold']);
    const count = book[1].data;
    expect(count.map((r) => r[0])).toEqual(['Bottle', 'Spirits · Bourbon', 'Buffalo Trace', 'Spirits · Bourbon total', 'Beer · Lager', 'Miller Lite', 'Beer · Lager total', 'Total']);
    expect(count[2].slice(0, 7)).toEqual(['Buffalo Trace', 'Spirits', 'Bourbon', '750 ml', 1, 0, 1]);
    expect(count[count.length - 1]).toContainEqual(83); // total: $27 + 2 cases × $28
    expect(book[3].data[2]).toEqual(['Buffalo Trace', 1, 3, 2, 'bottles', 54]); // row 1 is the sheet's note
  });

  test('the menu downloads as Excel and PDF, like the Menu check-up screen', async ({ page }) => {
    await setUp(page);
    await page.getByTestId('tab-menu').click();

    const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-menu').getByTestId('export-xlsx').click()]);
    expect(xlsx.suggestedFilename()).toMatch(/^shakewise-menu-\d{4}-\d{2}-\d{2}\.xlsx$/);
    // The full menu comes out list by list, the way a menu reads.
    const book = await sheetsOf(xlsx);
    expect(book.map((s) => s.sheet)).toEqual(['Summary', 'Signature cocktails', 'Spirits', 'Beer list']);
    expect(book[1].data[1]).toEqual(['Drink', 'Kind', 'Detail', 'Cost', 'Menu price', 'Cost %', 'Target', 'Status', 'Suggested', 'Gain per sale']);
    expect(book.flatMap((s) => s.data.map((r) => r[0]))).toEqual(expect.arrayContaining(['Buffalo Trace', 'Miller Lite', 'Old Fashioned (example)']));

    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-menu').getByTestId('export-pdf').click()]);
    expect((await bytes(pdf)).toString('latin1')).toContain('Menu check-up');
  });

  test('signed out: the buttons ask you to sign in, and nothing downloads', async ({ page }) => {
    await mockEmptyTables(page);
    await openApp(page);
    await page.getByTestId('tab-menu').click();
    let downloaded = false;
    page.on('download', () => (downloaded = true));
    await page.getByTestId('export-menu').getByTestId('export-pdf').click();
    await expect(page.getByTestId('export-note')).toHaveText('Sign in to download. Exports are part of Shakewise Pro, free during the beta.');
    await expect(page.getByTestId('sign-in-email')).toBeFocused();
    expect(downloaded).toBe(false);
  });

  test('billing on, not Pro: it explains, offers Upgrade, and nothing downloads', async ({ page }) => {
    await setUp(page, { billing: true });
    let checkout = false;
    await page.route('**/api/billing/checkout', (r) => {
      checkout = true;
      return r.fulfill({ json: { url: '/?checkout=test' } });
    });
    await page.getByTestId('tab-menu').click();
    let downloaded = false;
    page.on('download', () => (downloaded = true));
    await page.getByTestId('export-menu').getByTestId('export-xlsx').click();
    await expect(page.getByTestId('export-note')).toHaveText('Downloading as PDF or Excel is part of Shakewise Pro.');
    expect(downloaded).toBe(false);
    await page.getByTestId('export-upgrade').click();
    await expect.poll(() => checkout).toBe(true);
  });

  test('billing on, with Pro: downloads work', async ({ page }) => {
    await setUp(page, {
      billing: true,
      subscription: [{ user_id: '00000000-0000-0000-0000-000000000001', venue_id: TEST_VENUE.id, status: 'active', cancel_at_period_end: false, current_period_end: null, cancel_at: null }],
    });
    await page.getByTestId('tab-menu').click();
    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-menu').getByTestId('export-pdf').click()]);
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  });
});

test.describe('Bar + kitchen in one file', () => {
  test.skip(!ref || !searwiseUrl(), 'Set NEXT_PUBLIC_SEARWISE_URL to connect Searwise');
  const SEARWISE = searwiseUrl() ?? '';
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const KITCHEN = {
    report: {
      brand: 'Searwise',
      title: 'Kitchen inventory',
      subtitle: '',
      fileName: 'Searwise count - 2026-12-01',
      summary: [],
      sections: [
        { title: 'Count', columns: [{ header: 'Item', kind: 'text', width: 28 }, { header: 'Value', kind: 'money', width: 11 }], rows: [{ heading: 'Walk-in cooler' }, ['Chicken breast', 291.6]], total: ['Total', 291.6] },
      ],
    },
    totals: { countedAt: '2026-12-01T22:00:00Z', previousAt: null, onHand: 291.6, toOrder: 129.6, orderItems: 1, used: null, explained: null, unaccounted: null },
  };

  async function countOnce(page: Page) {
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('inventory-start').click();
    await page.locator('[data-testid="count-row"][data-item="Buffalo Trace"]').getByTestId('count-full').fill('1');
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('count-results')).toBeVisible();
  }

  test('no kitchen counts in Searwise: no bar + kitchen download', async ({ page }) => {
    await page.route(`https://${ref}.supabase.co/rest/v1/food_counts**`, (r) => r.fulfill({ json: [] }));
    await setUp(page, { counts: [lastWeek] });
    await countOnce(page);
    await expect(page.getByTestId('export-bar-kitchen')).toHaveCount(0);
  });

  test('with a kitchen count, both go into one Excel file: overview, bar, then kitchen', async ({ page }) => {
    const asked: { url: string; auth?: string; venue?: string }[] = [];
    await page.route(`https://${ref}.supabase.co/rest/v1/food_counts**`, (r) => r.fulfill({ json: [{ counted_at: '2026-12-01T22:00:00Z' }] }));
    await page.route(`${SEARWISE}/api/report/inventory**`, (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      asked.push({ url: req.url(), auth: req.headers()['authorization'], venue: req.headers()['x-shakewise-venue'] });
      return route.fulfill({ json: KITCHEN, headers: cors });
    });
    await setUp(page, { counts: [lastWeek] });
    await countOnce(page);

    await expect(page.getByTestId('export-bar-kitchen')).toContainText('With your Searwise kitchen count, in one file.');
    const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-both-xlsx').click()]);
    expect(xlsx.suggestedFilename()).toMatch(/^Bar and kitchen inventory - Test Bar - \d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toContain('near=');
    expect(asked[0].auth).toMatch(/^Bearer .+/);
    expect(asked[0].venue).toBe(TEST_VENUE.id);
    const sheets = await sheetsOf(xlsx);
    expect(sheets.map((s) => s.sheet)).toEqual(['Summary', 'Overview', 'Bar · Count', 'Bar · Value by category', 'Bar · Order list', 'Bar · Usage and variance', 'Bar · Drinks sold', 'Kitchen · Count']);
    const overview = sheets[1].data;
    expect(overview.find((r) => r[0] === 'On hand')).toEqual(['On hand', 27, 291.6, 318.6]);
    expect(sheets[7].data).toContainEqual(['Chicken breast', 291.6]);
  });

  test('if Searwise can’t send the kitchen count, it says why', async ({ page }) => {
    await page.route(`https://${ref}.supabase.co/rest/v1/food_counts**`, (r) => r.fulfill({ json: [{ counted_at: '2026-12-01T22:00:00Z' }] }));
    await page.route(`${SEARWISE}/api/report/inventory**`, (route) =>
      route.request().method() === 'OPTIONS'
        ? route.fulfill({ status: 204, headers: cors })
        : route.fulfill({ status: 402, json: { error: 'Inventory is part of Searwise Pro. Upgrade to count and upload inventories.' }, headers: cors }),
    );
    await setUp(page, { counts: [lastWeek] });
    await countOnce(page);
    await page.getByTestId('export-both-pdf').click();
    await expect(page.getByTestId('export-bar-kitchen').getByTestId('export-note')).toHaveText('Inventory is part of Searwise Pro. Upgrade to count and upload inventories.');
  });

  test('the bar report endpoint needs a sign-in, and only Searwise’s pages may read it from another site', async ({ request }) => {
    const res = await request.get('/api/report/inventory', { headers: { origin: SEARWISE } });
    expect([401, 503]).toContain(res.status()); // 503 where the server keys aren't set
    expect(res.headers()['access-control-allow-origin']).toBe(SEARWISE);
    const other = await request.fetch('/api/report/inventory', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    expect(other.headers()['access-control-allow-origin']).toBeUndefined();
  });
});
