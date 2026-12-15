import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, mockUploadHistory, mockWaste, openApp, ref, signInAs, TEST_USER_ID, type CountRow, type Row } from './helpers';

/**
 * Inventory's summary for a month or any dates picked: used, sales, purchases (by invoice date),
 * opening and closing stock, waste. Everything by the date it happened, however late it was entered.
 */

const bar = (): Row[] => [{ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 30, menu_price: 10 }];
const line = { itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 30 } as const;
const noon = (day: string) => new Date(`${day}T12:00:00`).toISOString();

// Nov 1: 5 bottles. Nov 15: 3 (2 received, 40 sold), entered on Dec 10. Dec 1: 2 (20 sold).
const counts = (): CountRow[] => [
  { id: 'a', counted_at: noon('2026-11-01'), note: '', lines: [{ ...line, full: 5, partial: 0, received: 0 }], sales: [] },
  {
    id: 'b',
    counted_at: noon('2026-11-15'),
    created_at: '2026-12-10T15:00:00.000Z',
    note: 'Entered late',
    lines: [{ ...line, full: 3, partial: 0, received: 2 }],
    sales: [{ key: 'item:bt', name: 'Buffalo Trace', sold: 40 }],
  },
  { id: 'c', counted_at: noon('2026-12-01'), note: '', lines: [{ ...line, full: 2, partial: 0, received: 0 }], sales: [{ key: 'item:bt', name: 'Buffalo Trace', sold: 20 }] },
];

async function open(page: Page) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts());
  await mockUploadHistory(page, [
    // Scanned on Dec 14, dated Nov 12: November's purchases.
    {
      id: 'i1', kind: 'invoice', doc_date: '2026-11-12', invoice_date: '2026-11-12', date_from: null, vendor: 'RNDC', file_name: '', total: 300, quantity: 10,
      lines: [], created_at: '2026-12-14T15:00:00.000Z', user_id: TEST_USER_ID,
    },
    {
      id: 'i2', kind: 'invoice', doc_date: '2026-10-20', invoice_date: '2026-10-20', date_from: null, vendor: 'SG', file_name: '', total: 120, quantity: 4,
      lines: [], created_at: '2026-12-14T15:00:00.000Z', user_id: TEST_USER_ID,
    },
  ]);
  await mockWaste(page, [
    { id: 'w1', price_item_id: 'bt', amount: 1, unit_cost: 27.75, reason: 'kitchen', note: '', logged_at: noon('2026-11-20'), created_at: '2026-12-14T15:00:00.000Z', user_id: TEST_USER_ID },
  ]);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await openApp(page);
  await page.getByTestId('view-inventory').click();
}

test.describe('Beverage cost by the dates things happened', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a month counts what happened in it, however late it was entered', async ({ page }) => {
    await open(page);
    // October has only an invoice in it, and is still there to look back on.
    await expect(page.getByTestId('inventory-month').locator('option')).toHaveText(['December 2026', 'November 2026', 'October 2026', 'Pick dates…']);
    await page.getByTestId('inventory-month').selectOption('2026-11');
    await expect(page.getByTestId('month-name')).toHaveText('November 2026 beverage cost');
    await expect(page.getByTestId('month-used')).toHaveText('$120.00');
    await expect(page.getByTestId('month-sales')).toHaveText('$400.00');
    await expect(page.getByTestId('month-pct')).toHaveText('30.0%');
    await expect(page.getByTestId('month-purchases')).toHaveText('$300.00'); // dated Nov 12, scanned Dec 14
    await expect(page.getByTestId('month-waste')).toHaveText('$27.75');
    await expect(page.getByTestId('month-closing')).toHaveText('$90.00');
    await expect(page.getByTestId('count-history-row')).toHaveCount(2); // Nov 1 and Nov 15

    await page.getByTestId('inventory-month').selectOption('2026-10');
    await expect(page.getByTestId('month-purchases')).toHaveText('$120.00');
    await expect(page.getByTestId('inventory-no-counts-in-range')).toBeVisible();
  });

  test('any dates picked: across months, with stock at each end', async ({ page }) => {
    await open(page);
    await page.getByTestId('inventory-month').selectOption('custom');
    await page.getByTestId('inventory-from').fill('2026-11-10');
    await page.getByTestId('inventory-to').fill('2026-12-05');
    await expect(page.getByTestId('month-name')).toHaveText('Nov 10 – Dec 5, 2026 beverage cost');
    await expect(page.getByTestId('month-used')).toHaveText('$150.00'); // both periods ending in it
    await expect(page.getByTestId('month-sales')).toHaveText('$600.00');
    await expect(page.getByTestId('month-purchases')).toHaveText('$300.00');
    await expect(page.getByTestId('month-opening')).toHaveText('$150.00'); // the Nov 1 count, where its first period starts
    await expect(page.getByTestId('month-closing')).toHaveText('$60.00'); // Dec 1
    await expect(page.getByTestId('count-history-row')).toHaveCount(2); // Nov 15 and Dec 1

    // Back to a month.
    await page.getByTestId('inventory-month').selectOption('2026-12');
    await expect(page.getByTestId('inventory-from')).toHaveCount(0);
    await expect(page.getByTestId('month-name')).toHaveText('December 2026 beverage cost');
  });
});
