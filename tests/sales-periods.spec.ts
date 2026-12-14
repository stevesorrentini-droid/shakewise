import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs, type CountRow, type Row } from './helpers';

/**
 * Going back with sales reports: a report from any period goes on the count that closes the dates
 * printed on it (the AI is mocked here), from Inventory's sales card or from a count that isn't
 * the right one.
 */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, menu_price: 9 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31, menu_price: 10 },
];

const bt = (full: number) => ({ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full, partial: 0, received: 0 });
const count = (id: string, day: string, full: number, sold = 0): CountRow => ({
  id,
  counted_at: `${day}T17:00:00.000Z`,
  note: '',
  lines: [bt(full)],
  sales: sold ? [{ key: 'item:bt', name: 'Buffalo Trace', sold }] : [],
});
// Oct 31 → Nov 15 → Nov 30 → Dec 10. Only the latest period has sales so far.
const history = () => [count('oct', '2026-10-31', 10), count('n1', '2026-11-15', 8), count('n2', '2026-11-30', 5), count('d1', '2026-12-10', 4, 15)];

const CSV = { name: 'product-mix.csv', mimeType: 'text/csv', buffer: Buffer.from('Business dates,11/15/2026 - 11/30/2026\nItem,Qty Sold\nBT NEAT,30\n') };

async function openInventory(page: Page, counts: CountRow[], report: { from: string; to: string }) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await page.route('**/api/sales/read', (r) => r.fulfill({ json: { ...report, lines: [{ name: 'BT NEAT', sold: 30, match: 'item:bt', note: '' }] } }));
  await openApp(page);
  await page.getByTestId('view-inventory').click();
}

test.describe('Sales reports for any period', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a report for an earlier period finds its count by its dates, and fills in that month', async ({ page }) => {
    const counts = history();
    await openInventory(page, counts, { from: '2026-11-15', to: '2026-11-30' });
    await page.getByTestId('sales-periods-toggle').click();
    await expect(page.getByTestId('sales-periods-toggle')).toContainText('Every period (3) · 2 without sales');
    await expect(page.getByTestId('sales-period-row')).toHaveCount(3);

    await page.getByTestId('sales-any-period').getByTestId('sales-upload-file').setInputFiles(CSV);
    await expect(page.getByTestId('sales-review-dates')).toHaveText('The report covers Nov 15 to Nov 30.');
    await page.getByTestId('sales-review-apply').click();
    await expect(page.getByTestId('sales-period-match')).toContainText("that's your Nov 15 to Nov 30 period");
    await expect(page.getByTestId('sales-period-select')).toHaveValue('n2');
    await page.getByTestId('sales-period-save').click();

    await expect(page.getByTestId('sales-period-saved')).toContainText('Saved to Nov 15 to Nov 30');
    expect(counts.find((c) => c.id === 'n2')?.sales).toEqual([{ key: 'item:bt', name: 'Buffalo Trace', sold: 30 }]);
    expect(counts.find((c) => c.id === 'd1')?.sales).toHaveLength(1); // the latest is untouched

    // November now has sales for its second period: 3 bottles ($81) on 30 × $9 = $270 → 30.0%.
    await page.getByTestId('inventory-month').selectOption('2026-11');
    await expect(page.getByTestId('month-pct')).toHaveText('30.0%');
  });

  test('a report whose dates match no period asks where it goes', async ({ page }) => {
    const counts = history();
    await openInventory(page, counts, { from: '2026-08-01', to: '2026-08-31' });
    await page.getByTestId('sales-any-period').getByTestId('sales-upload-file').setInputFiles(CSV);
    await page.getByTestId('sales-review-apply').click();
    await expect(page.getByTestId('sales-period-match')).toContainText("doesn't line up with a period");
    await page.getByTestId('sales-period-select').selectOption('n1');
    await page.getByTestId('sales-period-save').click();
    await expect(page.getByTestId('sales-period-saved')).toContainText('Saved to Oct 31 to Nov 15');
    expect(counts.find((c) => c.id === 'n1')?.sales).toHaveLength(1);
  });

  test("uploaded on the wrong count, it offers to put the report on the count that matches its dates", async ({ page }) => {
    const counts = history();
    await openInventory(page, counts, { from: '2026-11-15', to: '2026-11-30' });
    await page.getByTestId('sales-shortcut-open').click(); // the latest count, Dec 10
    await expect(page.getByTestId('count-results-date')).toContainText('Dec 10');
    await page.getByTestId('sales-card').getByTestId('sales-upload-file').setInputFiles(CSV);
    await page.getByTestId('sales-review-apply').click();
    await expect(page.getByTestId('sales-misplaced')).toContainText("That's your Nov 15 to Nov 30 period, not this one");
    await page.getByTestId('sales-misplaced-move').click();

    await expect(page.getByTestId('count-results-date')).toContainText('Nov 30');
    expect(counts.find((c) => c.id === 'n2')?.sales).toEqual([{ key: 'item:bt', name: 'Buffalo Trace', sold: 30 }]);
    expect(counts.find((c) => c.id === 'd1')?.sales).toEqual([{ key: 'item:bt', name: 'Buffalo Trace', sold: 15 }]);
  });
});
