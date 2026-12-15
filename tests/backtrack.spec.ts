import { test, expect, type Page } from '@playwright/test';
import { mockDeliveries, mockInventory, mockPriceItems, mockUploadHistory, openApp, ref, signInAs, type CountRow, type DeliveryRow, type Row, type UploadRow } from './helpers';

/**
 * Filling in the past: an invoice dated into a count's period after that count was saved, a count
 * uploaded with a date of its own, and the summary picking up what was just filed.
 */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, menu_price: 9 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31, menu_price: 10 },
];
const line = (itemId: 'bt' | 'cam', full: number, received = 0) => ({
  itemId,
  name: itemId === 'bt' ? 'Buffalo Trace' : 'Campari',
  category: 'spirit',
  type: itemId === 'bt' ? 'Bourbon' : 'Liqueur',
  format: 'bottle',
  sizeMl: itemId === 'bt' ? 750 : 1000,
  unitsPerCase: null,
  cost: itemId === 'bt' ? 27 : 31,
  full,
  partial: 0,
  received,
});
const row = (page: Page, name: string) => page.locator(`[data-testid="count-row"][data-item="${name}"]`);

async function open(page: Page, counts: CountRow[], deliveries: DeliveryRow[], uploads: UploadRow[] = []) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts);
  await mockDeliveries(page, deliveries);
  const posted = await mockUploadHistory(page, uploads);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await openApp(page);
  await page.getByTestId('view-inventory').click();
  return posted;
}

test.describe('Filling in the past', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('an invoice dated into a saved count’s period: the count offers to add it to Received, and usage follows', async ({ page }) => {
    const counts: CountRow[] = [
      { id: 'a', counted_at: '2026-11-28T17:00:00.000Z', note: '', lines: [line('bt', 4), line('cam', 2)], sales: [] },
      { id: 'b', counted_at: '2026-12-02T17:00:00.000Z', note: '', lines: [line('bt', 8), line('cam', 2, 1)], sales: [] },
    ];
    // Scanned later, dated Nov 30: 6 Buffalo Trace, 1 Campari (already typed in by hand on the count).
    await open(page, counts, [
      { price_item_id: 'bt', units: 6, vendor: 'RNDC', received_at: '2026-11-30T17:00:00.000Z' },
      { price_item_id: 'cam', units: 1, vendor: 'RNDC', received_at: '2026-11-30T17:00:00.000Z' },
    ]);
    await page.getByTestId('count-history-row').first().click();
    // Before: 4 + 0 − 8 = −4 bottles of Buffalo Trace, nothing used.
    const card = page.getByTestId('count-invoices-missing');
    await expect(card).toBeVisible();
    await expect(page.getByTestId('count-invoices-missing-line')).toHaveText(['Buffalo Trace: 6 bottles on invoices, Received 0 bottles']);

    await page.getByTestId('count-invoices-apply').click();
    await expect(page.getByTestId('count-invoices-updated')).toBeVisible();
    await expect(card).toHaveCount(0);
    const saved = counts.find((c) => c.id === 'b')!.lines as { itemId: string; received: number }[];
    expect(saved.map((l) => [l.itemId, l.received])).toEqual([
      ['bt', 6],
      ['cam', 1],
    ]);
    // 4 + 6 − 8 = 2 bottles used ($54); Campari 2 + 1 − 2 = 1 ($31).
    await expect(page.getByTestId('variance-used')).toHaveText('$85.00');
  });

  test('a count uploaded with its own date: Received fills from the invoices dated in its period', async ({ page }) => {
    const counts: CountRow[] = [{ id: 'a', counted_at: '2026-11-28T17:00:00.000Z', note: '', lines: [line('bt', 4)], sales: [] }];
    await open(page, counts, [
      { price_item_id: 'bt', units: 6, vendor: 'RNDC', received_at: '2026-11-30T06:00:00.000Z' },
      { price_item_id: 'bt', units: 2, vendor: 'RNDC', received_at: '2026-12-05T06:00:00.000Z' }, // after the uploaded count's date
    ]);
    await page.route('**/api/inventory/import', (r) =>
      r.fulfill({ json: { date: '2026-12-02', lines: [{ id: 'v0', heard: 'BUFFALO TRACE - 8', itemId: 'bt', full: 8, partial: 0, note: '' }] } }),
    );
    await page.getByTestId('inventory-import-count').click();
    await page.getByTestId('count-import-file').setInputFiles({ name: 'count.csv', mimeType: 'text/csv', buffer: Buffer.from('Item,On hand\nBUFFALO TRACE,8\n') });
    await page.getByTestId('count-import-apply').click();
    await expect(page.getByTestId('count-date')).toHaveValue('2026-12-02');
    await expect(row(page, 'Buffalo Trace').getByTestId('count-full')).toHaveValue('8');
    await expect(row(page, 'Buffalo Trace').getByTestId('count-received')).toHaveValue('6');
    await expect(page.getByTestId('count-invoiced-note')).toBeVisible();
  });

  test('an invoice scanned while Inventory is open shows in the summary straight away', async ({ page }) => {
    const counts: CountRow[] = [{ id: 'a', counted_at: `${new Date().toISOString().slice(0, 7)}-01T17:00:00.000Z`, note: '', lines: [line('bt', 4)], sales: [] }];
    const posted = await open(page, counts, []);
    await expect(page.getByTestId('month-purchases')).toHaveText('$0.00');
    const day = new Date().toISOString().slice(0, 10);
    const [y, m, d] = day.split('-');
    await page.route('**/api/invoices/read', (route) =>
      route.fulfill({
        json: {
          vendor: 'RNDC',
          invoiceDate: `${m}/${d}/${y}`,
          lines: [{ id: 'l1', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, units_per_case: null, cost: 27, quantity: 4, note: '', include: true }],
        },
      }),
    );
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-file').setInputFiles({ name: 'inv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await page.getByTestId('invoice-save').click();
    await expect.poll(() => posted.length).toBe(1);
    await page.getByTestId('invoice-close').click();
    await expect(page.getByTestId('month-purchases')).toHaveText('$108.00');
  });
});
