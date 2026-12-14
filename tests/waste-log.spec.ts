import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, mockWaste, openApp, ref, signInAs, TEST_USER_ID, type CountRow, type Row, type WasteRow } from './helpers';

/**
 * Inventory › Waste log: bottles that left the bar without being sold (to the kitchen, spilled,
 * broken…). Logged waste comes out of the next count's unaccounted gap.
 */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, par: 3 },
  { id: 'ml', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28 },
];

const waste = (o: Partial<WasteRow>): WasteRow => ({
  id: Math.random().toString(36).slice(2),
  price_item_id: 'bt',
  amount: 1,
  unit_cost: 27,
  reason: 'kitchen',
  note: '',
  logged_at: '2026-11-28T18:00:00.000Z',
  created_at: '2026-11-28T18:00:00.000Z',
  user_id: TEST_USER_ID,
  ...o,
});

async function signIn(page: Page, counts: CountRow[] = []) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions,upload_history}**`, (r) => r.fulfill({ json: [] }));
}

async function openTab(page: Page) {
  await page.getByTestId('view-inventory').click();
  await page.getByTestId('inventory-tab-waste').click();
  await expect(page.getByTestId('waste-log')).toBeVisible();
}

test.describe('Waste log', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a manager gives a bottle to the kitchen: logged with its cost, shown by month', async ({ page }) => {
    await signIn(page);
    const rows: WasteRow[] = [];
    const posted = await mockWaste(page, rows);
    await openApp(page);
    await openTab(page);
    await expect(page.getByTestId('waste-empty')).toBeVisible();

    // Nothing picked: says what's missing.
    await page.getByTestId('waste-submit').click();
    await expect(page.getByTestId('waste-error')).toHaveText('Pick the bottle.');

    await page.getByTestId('waste-item').selectOption({ label: 'Buffalo Trace' });
    await page.getByTestId('waste-amount').fill('1');
    await expect(page.getByTestId('waste-preview')).toHaveText('$27.00');
    await page.getByTestId('waste-reason-kitchen').click();
    await page.getByTestId('waste-note').fill('bourbon glaze');
    await page.getByTestId('waste-submit').click();

    await expect(page.getByTestId('waste-saved')).toHaveText('Logged: 1 bottle of Buffalo Trace, to the kitchen.');
    expect(posted[0]).toMatchObject({ price_item_id: 'bt', amount: 1, unit_cost: 27, reason: 'kitchen', note: 'bourbon glaze' });
    await expect(page.getByTestId('waste-entry-name')).toHaveText(['1 bottle · Buffalo Trace']);
    await expect(page.getByTestId('waste-entry-reason')).toHaveText(['To the kitchen']);
    await expect(page.getByTestId('waste-entry-value')).toHaveText(['$27.00']);
    await expect(page.getByTestId('waste-period-total')).toHaveText(['$27.00']);
  });

  test('a case of beer is logged in cans', async ({ page }) => {
    await signIn(page);
    const posted = await mockWaste(page, []);
    await openApp(page);
    await openTab(page);
    await page.getByTestId('waste-item').selectOption({ label: 'Miller Lite' });
    await expect(page.getByTestId('waste-form')).toContainText('How many cans');
    await page.getByTestId('waste-amount').fill('3');
    await expect(page.getByTestId('waste-preview')).toHaveText('$3.50'); // 3 of 24 × $28
    await page.getByTestId('waste-reason-broken').click();
    await page.getByTestId('waste-submit').click();
    await expect(page.getByTestId('waste-saved')).toContainText('3 cans of Miller Lite, broken');
    expect(posted[0]).toMatchObject({ price_item_id: 'ml', amount: 0.125, reason: 'broken' });
  });

  test('by week, month, quarter or year, with $ by reason; an entry can be removed', async ({ page }) => {
    const rows = [
      waste({ id: 'a', logged_at: '2026-12-02T18:00:00.000Z', reason: 'kitchen', amount: 1 }),
      waste({ id: 'b', logged_at: '2026-12-03T18:00:00.000Z', reason: 'spill', amount: 0.5 }),
      waste({ id: 'c', logged_at: '2026-11-10T18:00:00.000Z', reason: 'broken', amount: 1 }),
    ];
    await signIn(page);
    await mockWaste(page, rows);
    await openApp(page);
    await openTab(page);
    await expect(page.getByTestId('waste-period-label')).toHaveText(['Dec 2026', 'Nov 2026']);
    await expect(page.getByTestId('waste-period-total')).toHaveText(['$40.50', '$27.00']);
    await expect(page.getByTestId('waste-period-reasons').first()).toHaveText('To the kitchen $27.00 · Spilled $13.50');
    await page.getByTestId('waste-grain-quarter').click();
    await expect(page.getByTestId('waste-period-label')).toHaveText(['Q4 2026']);
    await expect(page.getByTestId('waste-period-total')).toHaveText(['$67.50']);
    await page.getByTestId('waste-grain-week').click();
    await expect(page.getByTestId('waste-period-label')).toHaveText(['Week of Nov 30, 2026', 'Week of Nov 9, 2026']);

    await page.getByTestId('waste-entry').filter({ hasText: 'Spilled' }).getByTestId('waste-entry-delete').click();
    await expect(page.getByTestId('waste-entry')).toHaveCount(2);
    expect(rows.map((r) => r.id)).toEqual(['a', 'c']);
  });

  test('logged waste comes out of the count’s unaccounted gap', async ({ page }) => {
    const line = { itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27 } as const;
    const counts: CountRow[] = [
      { id: 'prev', counted_at: '2026-11-24T17:00:00.000Z', note: '', lines: [{ ...line, full: 3, partial: 0, received: 0 }], sales: [] },
      { id: 'now', counted_at: '2026-12-01T17:00:00.000Z', note: '', lines: [{ ...line, full: 1, partial: 0, received: 1 }], sales: [{ key: 'item:bt', name: 'Buffalo Trace', sold: 25 }] },
    ];
    await signIn(page, counts);
    await mockWaste(page, [waste({ amount: 1, logged_at: '2026-11-28T18:00:00.000Z' })]);
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('count-history-row').first().click();

    // 3 + 1 − 1 = 3 used ($81); sales explain $39.92; 1 bottle to the kitchen ($27); $14.08 unaccounted.
    await expect(page.getByTestId('variance-used')).toHaveText('$81.00');
    await expect(page.getByTestId('variance-expected')).toHaveText('$39.92');
    await expect(page.getByTestId('variance-waste')).toContainText('$27.00');
    await expect(page.getByTestId('variance-gap')).toHaveText('$14.08');
    await expect(page.getByTestId('variance-waste-units')).toHaveText(['1 bottle']);

    // Logging more on the Waste log updates the count when you come back.
    await page.getByTestId('inventory-tab-waste').click();
    await page.getByTestId('waste-item').selectOption({ label: 'Buffalo Trace' });
    await page.getByTestId('waste-amount').fill('0.5');
    await page.getByTestId('waste-day').fill('2026-11-30');
    await page.getByTestId('waste-reason-spill').click();
    await page.getByTestId('waste-submit').click();
    await expect(page.getByTestId('waste-saved')).toBeVisible();
    await page.getByTestId('inventory-tab-counts').click();
    await expect(page.getByTestId('variance-gap')).toHaveText('$0.58'); // 14.08 − 13.50
  });
});
