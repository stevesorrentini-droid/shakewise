import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs, type CountRow, type Row } from './helpers';

/**
 * Batches on the count sheet: house-made recipes and batches from the Batches tab are counted like
 * bottles, valued at what they cost to make, and the liquor in them counts as still on hand.
 */

const bar = (): Row[] => [
  { id: 'teq', name: 'Espolòn Blanco', category: 'spirit', type: 'Tequila', format: 'bottle', size_ml: 1000, cost: 30, par: null },
  { id: 'ts', name: 'Triple sec', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 750, cost: 15, par: null },
];

const ing = (id: string, name: string, quantity: string, extra: Record<string, unknown> = {}) => ({
  id, name, quantity, unit: 'oz', price: '', size: '', buyUnit: 'ml', ...extra,
});

/** A margarita (2 oz tequila, 1 oz triple sec, 1 oz lime) batched into 1 L bottles, and a $2 syrup that makes 1 L. */
const cocktails = [
  {
    id: 'marg',
    name: 'Margarita',
    ingredients: [
      ing('r1', 'Espolòn Blanco', '2', { priceItemId: 'teq' }),
      ing('r2', 'Triple sec', '1', { priceItemId: 'ts' }),
      ing('r3', 'Lime juice', '1', { price: '8', size: '32', buyUnit: 'oz' }),
    ],
    sell_price: 12,
    target_pct: 20,
    spec: null,
    batch: null,
    batch_plans: [{ id: 'litre', target: 'container', containerMl: 1000, drinks: 20, dilutionPct: 0, leaveOut: [] }],
  },
  {
    id: 'syrup',
    name: 'Simple syrup',
    ingredients: [ing('s1', 'Sugar', '16', { price: '4', size: '32', buyUnit: 'oz' })],
    sell_price: null,
    target_pct: null,
    spec: null,
    batch: { yieldAmount: '1', yieldUnit: 'L' },
    batch_plans: null,
  },
];

const batchRow = (page: Page, name: string) => page.locator(`[data-testid="count-batch-row"][data-batch="${name}"]`);

async function openInventory(page: Page, counts: CountRow[]) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts);
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: cocktails }) : r.fulfill({ status: 201, json: [] })));
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
  await openApp(page);
  await page.getByTestId('view-inventory').click();
}

/** Last week: 3 bottles of tequila, nothing batched. */
const lastWeek = (): CountRow => ({
  id: 'before',
  counted_at: '2026-12-03T17:00:00.000Z',
  note: '',
  lines: [
    { itemId: 'teq', name: 'Espolòn Blanco', category: 'spirit', type: 'Tequila', format: 'bottle', sizeMl: 1000, unitsPerCase: null, cost: 30, full: 3, partial: 0, received: 0 },
    { itemId: 'ts', name: 'Triple sec', category: 'spirit', type: 'Liqueur', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 15, full: 1, partial: 0, received: 0 },
  ],
  sales: [],
});

test.describe('Counting batches', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('batches are on the sheet, count like bottles, and the liquor in them is still on hand', async ({ page }) => {
    const counts = [lastWeek()];
    await openInventory(page, counts);
    await page.getByTestId('inventory-start').click();

    await expect(page.getByTestId('count-batches')).toBeVisible();
    await expect(batchRow(page, 'Simple syrup')).toContainText('House-made · makes 1 L · $2.00 a batch');
    // A 1 L margarita batch: half a bottle of tequila ($15), a third of the triple sec ($5), $2.11 of lime.
    const marg = batchRow(page, 'Margarita batch');
    await expect(marg).toContainText('1 L bottle · no water · $22.11 a batch');

    await page.locator('[data-testid="count-row"][data-item="Espolòn Blanco"]').getByTestId('count-full').fill('1');
    await marg.getByTestId('count-batch-plus').click();
    await marg.getByTestId('count-batch-plus').click();
    await expect(marg.getByTestId('count-batch-value')).toHaveText('$44.22');
    await batchRow(page, 'Simple syrup').getByTestId('count-batch-partial').selectOption('0.5');
    // $30 of tequila on the shelf, $44.22 of margarita batch, $1 of syrup.
    await expect(page.getByTestId('count-total')).toHaveText('$75.22');

    // Find a bottle finds batches too.
    await page.getByTestId('count-search').fill('syrup');
    await expect(page.getByTestId('count-batch-row')).toHaveCount(1);
    await page.getByTestId('count-search').fill('');

    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('count-value-total')).toHaveText('$75.22');
    await expect(page.getByTestId('count-value-total').locator('..')).toContainText('2 items counted, 2 batches');
    await expect(page.getByTestId('count-value-batches')).toHaveText('$45.22');
    await expect(page.getByTestId('count-batch-line')).toHaveCount(2);
    await expect(page.getByTestId('count-batch-line').filter({ hasText: 'Margarita batch' })).toContainText('2 batches');

    // Saved with what was in the batch that day.
    const saved = counts.find((c) => c.id !== 'before') as CountRow & { batches: Record<string, unknown>[] };
    expect(saved.batches).toHaveLength(2);
    const margSaved = saved.batches.find((b) => b.key === 'plan:marg:litre')!;
    expect(margSaved).toMatchObject({ name: 'Margarita batch', full: 2, partial: 0, cost: 22.11 });
    expect(margSaved.parts).toEqual([
      { itemId: 'teq', units: 0.5 },
      { itemId: 'ts', units: 0.3333 },
    ]);

    // Tequila: 3 last week, 1 on the shelf + 1 in batches now = 1 used, not 2.
    const tequila = page.getByTestId('variance-row').filter({ hasText: 'Espolòn Blanco' });
    await expect(tequila).toContainText('1 bottle');
    await expect(tequila.getByTestId('variance-in-batches')).toHaveText('In batches: 0 bottles then, 1 bottle now');
    await expect(page.getByTestId('variance')).toContainText('Liquor in your counted batches counts as still on hand.');
  });

  test('a saved count’s batches come back when it’s corrected', async ({ page }) => {
    const withBatch: CountRow & { batches: unknown[] } = {
      ...lastWeek(),
      batches: [{ key: 'plan:marg:litre', name: 'Margarita batch', detail: '1 L bottle · no water', yieldMl: 1000, cost: 18, full: 1, partial: 0.5, parts: [{ itemId: 'teq', units: 0.5 }] }],
    };
    await openInventory(page, [withBatch]);
    await page.getByTestId('count-history-row').first().click();
    await expect(page.getByTestId('count-value-batches')).toHaveText('$27.00'); // 1.5 × that day's $18
    await page.getByTestId('count-edit').click();
    const marg = batchRow(page, 'Margarita batch');
    await expect(marg.getByTestId('count-batch-full')).toHaveValue('1');
    await expect(marg.getByTestId('count-batch-partial')).toHaveValue('0.5');
    // Still that day's cost, not today's $22.11.
    await expect(marg).toContainText('$18.00 a batch');
  });

  test('counted by voice: a batch said out loud fills in its row', async ({ page }) => {
    await openInventory(page, []);
    const sent: string[] = [];
    await page.route('**/api/inventory/voice', async (route) => {
      sent.push((route.request().postDataJSON() as { transcript: string }).transcript);
      await route.fulfill({
        json: {
          lines: [
            { heard: 'margarita batch two and a half', itemId: 'plan:marg:litre', full: 2, partial: 0.5, note: '' },
            { heard: 'tequila one', itemId: 'teq', full: 1, partial: 0, note: '' },
          ],
        },
      });
    });
    await page.getByTestId('inventory-start').click();
    await page.getByTestId('voice-transcript').fill('Margarita batch two and a half. Tequila one.');
    await page.getByTestId('voice-read').click();
    await expect(page.getByTestId('voice-review-totals')).toContainText('Margarita batch: 2 batches + .5 open');
    await page.getByTestId('voice-review-apply').click();
    const marg = batchRow(page, 'Margarita batch');
    await expect(marg.getByTestId('count-batch-full')).toHaveValue('2');
    await expect(marg.getByTestId('count-batch-partial')).toHaveValue('0.5');
    await expect(page.locator('[data-testid="count-row"][data-item="Espolòn Blanco"]').getByTestId('count-full')).toHaveValue('1');
    expect(sent).toHaveLength(1);
  });

  test('no batches made yet: the sheet is bottles only', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await mockInventory(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('inventory-start').click();
    await expect(page.getByTestId('count-row')).toHaveCount(2);
    await expect(page.getByTestId('count-batches')).toHaveCount(0);
  });
});
