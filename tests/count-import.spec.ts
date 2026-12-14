import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs, type CountRow, type Row } from './helpers';

/**
 * Inventory by the month, and bringing in a count done somewhere else: an uploaded count is read
 * (the AI is mocked here), checked, opened on the count sheet under its date, and saved from there.
 */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, menu_price: 9 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31, menu_price: 10 },
];

const row = (page: Page, name: string) => page.locator(`[data-testid="count-row"][data-item="${name}"]`);

async function openInventory(page: Page, counts: CountRow[] = []) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await openApp(page);
  await page.getByTestId('view-inventory').click();
}

const bt = (full: number) => ({ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full, partial: 0, received: 0 });
const count = (id: string, day: string, full: number, sold = 0): CountRow => ({
  id,
  counted_at: `${day}T17:00:00.000Z`,
  note: '',
  lines: [bt(full)],
  sales: sold ? [{ key: 'item:bt', name: 'Buffalo Trace', sold }] : [],
});

test.describe('Inventory by the month', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  // Oct 31: 10 bottles. Nov 15: 8 (20 pours sold). Nov 30: 5 (30 sold). Dec 10: 4 (15 sold). $27 a bottle, $9 a pour.
  const history = () => [count('oct', '2026-10-31', 10), count('n1', '2026-11-15', 8, 20), count('n2', '2026-11-30', 5, 30), count('d1', '2026-12-10', 4, 15)];

  test('the newest month shows first, with its beverage cost %; picking a month shows its counts and %', async ({ page }) => {
    await openInventory(page, history());
    await expect(page.getByTestId('inventory-month')).toHaveValue('2026-12');
    // December: 1 bottle used ($27) on 15 × $9 = $135 of sales.
    await expect(page.getByTestId('month-pct')).toHaveText('20.0%');
    await expect(page.getByTestId('count-history-row')).toHaveCount(1);

    await page.getByTestId('inventory-month').selectOption('2026-11');
    // November: 2 + 3 bottles used ($135) on 50 × $9 = $450 of sales.
    await expect(page.getByTestId('month-pct')).toHaveText('30.0%');
    await expect(page.getByTestId('month-used')).toHaveText('$135.00');
    await expect(page.getByTestId('month-sales')).toHaveText('$450.00');
    await expect(page.getByTestId('month-opening')).toHaveText('$270.00'); // Oct 31, where November starts
    await expect(page.getByTestId('month-closing')).toHaveText('$135.00');
    await expect(page.getByTestId('count-history-row')).toHaveCount(2);
    await expect(page.getByTestId('month-card')).toContainText('November 2026 beverage cost');
  });

  test('compare: cost % by month, quarter or year, for one category, with where the money went', async ({ page }) => {
    await openInventory(page, history());
    const compare = page.getByTestId('compare');
    await expect(compare.getByTestId('compare-bar')).toHaveCount(2); // November, December
    await expect(compare.getByTestId('compare-pct')).toHaveText('20.0%'); // the newest, picked
    await compare.locator('[data-testid="compare-bar"][data-key="2026-11"]').click();
    await expect(compare.getByTestId('compare-pct')).toHaveText('30.0%');
    await expect(compare.getByTestId('compare-share')).toHaveText([/Spirits\s*100% · \$135\.00/]);

    // A quarter adds its periods up: 6 bottles ($162) on 65 × $9 = $585.
    await compare.getByTestId('compare-grain-quarter').click();
    await expect(compare.getByTestId('compare-bar')).toHaveCount(1);
    await expect(compare.getByTestId('compare-pct')).toHaveText('27.7%');
    await expect(compare.getByTestId('compare-detail')).toContainText('Q4 2026 · All drinks');

    await compare.getByTestId('compare-category').selectOption('spirit');
    await expect(compare.getByTestId('compare-detail')).toContainText('Q4 2026 · Spirits');
    await expect(compare.getByTestId('compare-pct')).toHaveText('27.7%');

    await compare.getByTestId('compare-grain-year').click();
    await compare.getByTestId('compare-table-toggle').click();
    await expect(compare.getByTestId('compare-row')).toHaveText([/2026\s*\$162\.00\s*\$585\.00\s*27\.7%/]);
  });

  test('a month whose counts have no sales yet says what to add', async ({ page }) => {
    await openInventory(page, [count('a', '2026-12-01', 6), count('b', '2026-12-08', 4)]);
    await expect(page.getByTestId('month-pct')).toHaveText('—');
    await expect(page.getByTestId('month-used')).toHaveText('$54.00');
    await expect(page.getByTestId('month-note')).toContainText('Add POS sales');
  });
});

test.describe('Upload an existing count', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a count from a spreadsheet is read, checked, opened on the sheet under its date, then saved', async ({ page }) => {
    const counts: CountRow[] = [];
    const sent: string[] = [];
    await openInventory(page, counts);
    await page.route('**/api/inventory/import', (r) => {
      sent.push(r.request().postDataBuffer()?.toString('latin1') ?? '');
      return r.fulfill({
        json: {
          date: '2026-11-30',
          lines: [
            { id: 'v0', heard: 'BUFFALO TRACE 750 - 3.5', itemId: 'bt', full: 3, partial: 0.5, note: '' },
            { id: 'v1', heard: 'CAMPARI LTR - 2', itemId: null, full: 2, partial: 0, note: 'two bottles could match' },
          ],
        },
      });
    });

    await page.getByTestId('inventory-import-count').click();
    await page.getByTestId('count-import-file').setInputFiles({
      name: 'november-count.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Item,On hand\nBUFFALO TRACE 750,3.5\nCAMPARI LTR,2\n'),
    });
    await expect(page.getByTestId('count-import-summary')).toContainText('Found 2 bottles, 1 not matched to your list');
    expect(sent[0]).toContain('name="text"');
    expect(sent[0]).toContain('BUFFALO TRACE 750');
    await expect(page.getByTestId('count-import-date')).toHaveValue('2026-11-30');

    // The one it wasn't sure of: it's the Campari.
    await page.getByTestId('count-import-match').nth(1).selectOption('cam');
    await page.getByTestId('count-import-apply').click();

    await expect(page.getByTestId('count-sheet')).toBeVisible();
    await expect(page.getByTestId('count-date')).toHaveValue('2026-11-30');
    await expect(row(page, 'Buffalo Trace').getByTestId('count-full')).toHaveValue('3');
    await expect(row(page, 'Buffalo Trace').getByTestId('count-partial')).toHaveValue('0.5');
    await expect(row(page, 'Campari').getByTestId('count-full')).toHaveValue('2');
    await page.getByTestId('count-save').click();

    await expect(page.getByTestId('count-results')).toBeVisible();
    expect(counts).toHaveLength(1);
    expect(counts[0].counted_at.slice(0, 10)).toBe('2026-11-30');
    expect(counts[0].note).toBe('Uploaded count');
  });

  test("the server's reason is shown when a count can't be read", async ({ page }) => {
    await openInventory(page);
    await page.route('**/api/inventory/import', (r) => r.fulfill({ status: 422, json: { error: 'No bottles with amounts found in that file.' } }));
    await page.getByTestId('inventory-import-count').click();
    await page.getByTestId('count-import-file').setInputFiles({ name: 'count.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') });
    await expect(page.getByTestId('count-import-error')).toHaveText('No bottles with amounts found in that file.');
  });

  test('the import route refuses a signed-out request', async ({ request }) => {
    const res = await request.post('/api/inventory/import', { multipart: { text: 'Titos,2' } });
    expect([401, 503]).toContain(res.status());
  });
});
