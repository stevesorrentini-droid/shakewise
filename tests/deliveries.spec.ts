import { test, expect, type Page } from '@playwright/test';
import { mockDeliveries, mockInventory, mockPriceItems, openApp, ref, signInAs, type CountRow, type DeliveryRow, type Row } from './helpers';

/**
 * Received from invoices (Pro): saving a scanned invoice logs what arrived, and the next
 * inventory count starts with Received filled in from it. The AI is mocked.
 */

const READ = {
  vendor: 'Southern Glazer’s',
  invoiceDate: '11/28/2026',
  lines: [
    { id: 'l1', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, units_per_case: null, cost: 27.75, quantity: 6, note: '', include: true },
    { id: 'l2', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28, quantity: 2, note: '', include: true },
    { id: 'l3', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, units_per_case: null, cost: 31, quantity: null, note: '', include: true },
  ],
};

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5 },
  { id: 'ml', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 27 },
];

async function scanInvoice(page: Page, deliveries: DeliveryRow[], opts: { billing?: boolean; refuse?: boolean } = {}) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockDeliveries(page, deliveries, { refuse: opts.refuse });
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await page.route('**/api/invoices/read', (route) => route.fulfill({ json: READ }));
  await openApp(page, opts.billing ? '/?billing=preview' : '/');
  await page.getByTestId('invoice-open').click();
  await page.getByTestId('invoice-file').setInputFiles({ name: 'inv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
  await expect(page.getByTestId('invoice-review')).toBeVisible();
}

const line = (page: Page, name: string) => page.getByTestId('invoice-line').filter({ has: page.locator(`input[value="${name}"]`) });

test.describe('Received from invoices', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('saving an invoice logs what arrived, in bottles and cases, with the vendor', async ({ page }) => {
    const deliveries: DeliveryRow[] = [];
    await scanInvoice(page, deliveries);
    await expect(line(page, 'Buffalo Trace').getByLabel('Line 1 received')).toHaveValue('6');
    await expect(line(page, 'Miller Lite').getByText('Received (cases)')).toBeVisible();
    // The AI misread one: fix it in the review.
    await line(page, 'Buffalo Trace').getByLabel('Line 1 received').fill('5');
    await page.getByTestId('invoice-save').click();

    await expect(page.getByTestId('invoice-delivered')).toHaveText(
      'What arrived is logged: Received fills in for 2 items on your next inventory count.',
    );
    expect(deliveries.map(({ price_item_id, units, vendor }) => ({ price_item_id, units, vendor }))).toEqual([
      { price_item_id: 'bt', units: 5, vendor: 'Southern Glazer’s' },
      { price_item_id: 'ml', units: 2, vendor: 'Southern Glazer’s' },
    ]);
    // Received on the invoice's date (midday Nov 28), not the day it was scanned, and tied to the invoice.
    const [first] = deliveries as (DeliveryRow & { upload_id?: string })[];
    expect(first.received_at).toBe(new Date(2026, 10, 28, 12).toISOString());
    expect(first.upload_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set(deliveries.map((d) => (d as { upload_id?: string }).upload_id)).size).toBe(1);
  });

  test('if logging fails, the prices are still saved and it says to type Received in', async ({ page }) => {
    await scanInvoice(page, [], { refuse: true });
    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toContainText('Saved 3 to your price list');
    await expect(page.getByTestId('invoice-delivery-error')).toContainText('Type them in when you count.');
  });

  test('billing on, not Pro: no Received field and nothing logged', async ({ page }) => {
    const deliveries: DeliveryRow[] = [];
    await scanInvoice(page, deliveries, { billing: true });
    await expect(page.getByLabel('Line 1 received')).toHaveCount(0);
    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toBeVisible();
    await expect(page.getByTestId('invoice-delivered')).toHaveCount(0);
    expect(deliveries).toEqual([]);
  });

  test('a bottle list import never logs deliveries (its quantities are what is on the shelf)', async ({ page }) => {
    const deliveries: DeliveryRow[] = [];
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await mockDeliveries(page, deliveries);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await page.route('**/api/bottles/import', (route) => route.fulfill({ json: { ...READ, vendor: '', invoiceDate: '' } }));
    await openApp(page);
    await page.getByTestId('import-open').click();
    await page.getByTestId('import-file').setInputFiles({ name: 'list.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await expect(page.getByLabel('Line 1 received')).toHaveCount(0);
    await page.getByTestId('import-save').click();
    await expect(page.getByTestId('import-summary')).toBeVisible();
    expect(deliveries).toEqual([]);
  });
});

test.describe('The next count starts with Received filled in', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const lastCount: CountRow = {
    id: 'c1',
    counted_at: '2026-11-28T17:00:00.000Z',
    created_at: '2026-11-29T02:30:00.000Z', // saved after close
    note: '',
    lines: [],
    sales: [],
  };

  async function openInventory(page: Page, counts: CountRow[], deliveries: DeliveryRow[]) {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await mockInventory(page, counts);
    const queries = await mockDeliveries(page, deliveries);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    return queries;
  }

  const row = (page: Page, name: string) => page.locator(`[data-testid="count-row"][data-item="${name}"]`);

  const dated: DeliveryRow[] = [
    { price_item_id: 'bt', units: 9, vendor: 'SG', received_at: '2026-11-27T15:00:00.000Z' }, // dated before the last count: in it
    // Early morning UTC: before midday on that day anywhere in the US.
    { price_item_id: 'bt', units: 6, vendor: 'SG', received_at: '2026-11-29T06:00:00.000Z' },
    { price_item_id: 'bt', units: 4, vendor: 'SG', received_at: '2026-11-30T06:00:00.000Z' },
    { price_item_id: 'bt', units: 2, vendor: 'RNDC', received_at: '2026-12-01T06:00:00.000Z' },
    { price_item_id: 'ml', units: 1.5, vendor: 'SG', received_at: '2026-12-01T06:00:00.000Z' },
  ];

  test('invoices dated after the last count, up to this one, are added up per bottle; older ones are left out', async ({ page }) => {
    const queries = await openInventory(page, [lastCount], [...dated]);
    await page.getByTestId('inventory-start').click();

    await expect(row(page, 'Buffalo Trace').getByTestId('count-received')).toHaveValue('12');
    await expect(row(page, 'Miller Lite').getByTestId('count-received')).toHaveValue('1.5');
    await expect(page.getByTestId('count-invoiced-note')).toContainText('Received is filled in from your invoices dated after your last count');
    expect(queries).toHaveLength(1);
    expect(queries[0].startsWith(`${lastCount.counted_at}..`)).toBe(true);

    // It can still be changed by hand.
    await row(page, 'Buffalo Trace').getByTestId('count-received').fill('7');
    await expect(row(page, 'Buffalo Trace').getByTestId('count-received')).toHaveValue('7');
  });

  test('a count dated back: Received follows the date; what was typed by hand stays', async ({ page }) => {
    await openInventory(page, [lastCount], [...dated]);
    await page.getByTestId('inventory-start').click();
    await expect(row(page, 'Buffalo Trace').getByTestId('count-received')).toHaveValue('12');
    // Typed by hand: kept whatever the date.
    await row(page, 'Miller Lite').getByTestId('count-received').fill('3');

    // Counted on Nov 30 (midday): only what was dated up to then.
    await page.getByTestId('count-date').fill('2026-11-30');
    await expect(row(page, 'Buffalo Trace').getByTestId('count-received')).toHaveValue('10');
    await expect(row(page, 'Miller Lite').getByTestId('count-received')).toHaveValue('3');

    // Nov 29: just that morning's delivery.
    await page.getByTestId('count-date').fill('2026-11-29');
    await expect(row(page, 'Buffalo Trace').getByTestId('count-received')).toHaveValue('6');
    await expect(row(page, 'Miller Lite').getByTestId('count-received')).toHaveValue('3');
  });

  test('the very first count has nothing to fill in, and doesn\'t look', async ({ page }) => {
    const queries = await openInventory(page, [], [{ price_item_id: 'bt', units: 6, vendor: 'SG', received_at: '2026-12-01T15:00:00.000Z' }]);
    await page.getByTestId('inventory-start').click();
    await expect(row(page, 'Buffalo Trace').getByTestId('count-received')).toHaveValue('');
    await expect(page.getByTestId('count-invoiced-note')).toHaveCount(0);
    expect(queries).toEqual([]);
  });
});
