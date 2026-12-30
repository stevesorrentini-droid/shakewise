import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs, TEST_VENUE, type Row } from './helpers';

// Add a past month: upload a month-end sheet, check what was read, save it, and see it as that
// month's beverage cost and on the comparison chart. Numbers are made up.

const bar = (): Row[] => [{ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, menu_price: 9 }];

const SHEET = {
  name: 'november.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    [
      'November Inventory Breakdown:',
      '"October Ending Inventory: $20,000.00"',
      '"November Purchases: $5,000.00"',
      '"November Ending Inventory: $19,500.00"',
      'Keg Transferred to Banquets: $50.00',
      '"Total Beverage Cost: $5,450.00"',
      '"Liquor Sales: $8,000.00"',
      '"Wine Sales: $6,000.00"',
      '"Beer Sales: $4,000.00"',
      '"Total Beverage Sales: $18,000.00"',
      'November Beverage Cost Percentage: 30.28%',
    ].join('\n'),
  ),
};

async function openInventory(page: Page, rows: Record<string, unknown>[] = []) {
  const saved: Record<string, unknown>[] = [];
  const removed: string[] = [];
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, []);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await page.route(`https://${ref}.supabase.co/rest/v1/month_totals**`, async (route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: rows });
    if (req.method() === 'POST') {
      saved.push(req.postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 201, body: '' });
    }
    if (req.method() === 'DELETE') removed.push(req.url());
    return route.fulfill({ status: 204 });
  });
  await openApp(page);
  await page.getByTestId('view-inventory').click();
  return { saved, removed };
}

test.describe('Add a past month', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('upload a month-end sheet, check it, save it, and see the month', async ({ page }) => {
    const { saved } = await openInventory(page);
    await page.getByTestId('inventory-add-month').click();
    const form = page.getByTestId('month-totals-form');
    await form.getByTestId('month-totals-file').setInputFiles(SHEET);
    await expect(form.getByTestId('month-totals-read')).toHaveText('Read 10 numbers for November 2026. Check them, then save.');
    await expect(form.getByTestId('month-totals-month')).toHaveValue('2026-11');
    await expect(form.getByTestId('month-totals-opening')).toHaveValue('20000');
    await expect(form.getByTestId('month-totals-otherOut')).toHaveValue('50');
    await expect(form.getByTestId('month-totals-other-note')).toHaveValue('Keg Transferred to Banquets');
    await expect(form.getByTestId('month-totals-cost')).toHaveText('$5,450.00');
    await expect(form.getByTestId('month-totals-sales')).toHaveText('$18,000.00');
    await expect(form.getByTestId('month-totals-pct')).toHaveText('30.28%');
    await expect(form.getByTestId('month-totals-check')).toHaveCount(0);
    await form.getByTestId('month-totals-save').click();

    await expect(form).toHaveCount(0);
    expect(saved[0]).toMatchObject({
      venue_id: TEST_VENUE.id,
      month: '2026-11',
      opening_stock: 20000,
      purchases: 5000,
      closing_stock: 19500,
      other_out: 50,
      sales_spirit: 8000,
      sales_wine: 6000,
      sales_beer: 4000,
      sales_other: 0,
      source: 'november.csv',
    });
    const card = page.getByTestId('month-card');
    await expect(card.getByTestId('month-name')).toContainText('November 2026 beverage cost');
    await expect(card.getByTestId('month-from-sheet')).toHaveText('From your sheet');
    await expect(card.getByTestId('month-pct')).toHaveText('30.28%');
    await expect(card.getByTestId('month-used')).toHaveText('$5,450.00');
    await expect(card.getByTestId('month-sales')).toHaveText('$18,000.00');
    await expect(page.getByTestId('inventory-month')).toHaveValue('2026-11');
    await expect(page.getByTestId('compare-pct')).toHaveText('30.3%');
    await expect(page.getByTestId('compare-from-sheet')).toContainText('From your sheet');
  });

  test('typed in by hand, with a mistake caught before saving', async ({ page }) => {
    const { saved } = await openInventory(page);
    await page.getByTestId('inventory-add-month').click();
    const form = page.getByTestId('month-totals-form');
    await form.getByTestId('month-totals-month').fill('2026-10');
    await form.getByTestId('month-totals-opening').fill('1,000');
    await form.getByTestId('month-totals-purchases').fill('400');
    await form.getByTestId('month-totals-closing').fill('900');
    await form.getByTestId('month-totals-save').click();
    await expect(form.getByTestId('month-totals-error')).toHaveText('Add the month’s sales to see its %.');
    await form.getByTestId('month-totals-other').fill('2000');
    await expect(form.getByTestId('month-totals-pct')).toHaveText('25.00%');
    await form.getByTestId('month-totals-save').click();
    await expect(form).toHaveCount(0);
    expect(saved[0]).toMatchObject({ month: '2026-10', opening_stock: 1000, sales_other: 2000, source: '' });
    await expect(page.getByTestId('month-card').getByTestId('month-pct')).toHaveText('25.00%');
  });

  test('a saved month shows from the sheet, and can be removed after asking', async ({ page }) => {
    const { removed } = await openInventory(page, [
      { month: '2026-11', opening_stock: 20000, purchases: 5000, closing_stock: 19500, other_out: 50, other_out_note: 'Keg to banquets', sales_spirit: 8000, sales_wine: 6000, sales_beer: 4000, sales_other: 0, source: 'nov.xlsx' },
    ]);
    const card = page.getByTestId('month-card');
    await expect(card.getByTestId('month-pct')).toHaveText('30.28%');
    await expect(card.getByTestId('month-other-out')).toHaveText('$50.00');
    await card.getByTestId('month-sheet-remove').click();
    await card.getByTestId('month-sheet-remove-confirm').click();
    await expect(page.getByTestId('month-card')).toHaveCount(0);
    expect(removed[0]).toContain('month=eq.2026-11');
  });
});
