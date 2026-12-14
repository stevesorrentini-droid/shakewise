import { test, expect, type Page } from '@playwright/test';
import { mockCountDrafts, mockInventory, mockPriceItems, openApp, ref, signInAs, type CountRow, type Row } from './helpers';

/**
 * Autosave: a count in progress goes to the account as it's typed (a box left is the moment), sales
 * typed by hand save when their box is left, and an invoice being checked never vanishes with a tap
 * outside the box.
 */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, par: 3 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31, par: null },
];

const row = (page: Page, name: string) => page.locator(`[data-testid="count-row"][data-item="${name}"]`);

async function openInventory(page: Page, counts: CountRow[] = [], draft: Record<string, unknown> | null = null) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts);
  const drafts = await mockCountDrafts(page, draft);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await openApp(page);
  await page.getByTestId('view-inventory').click();
  return drafts;
}

test.describe('Autosave', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a count saves to the account when a box is left, with no Save button', async ({ page }) => {
    const drafts = await openInventory(page);
    await page.getByTestId('inventory-start').click();
    await expect(page.getByTestId('count-autosave')).toBeVisible();

    await row(page, 'Buffalo Trace').getByTestId('count-full').fill('4');
    // Tapping somewhere on the page that isn't a box.
    await page.getByTestId('count-sheet').locator('p').first().click();
    await expect(page.getByTestId('count-autosave')).toContainText('Saved to your account at');
    expect(drafts.saved.at(-1)).toMatchObject({ entries: { bt: { full: '4' } } });

    // Nothing shows as a count until it's saved as one.
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('count-results')).toBeVisible();
    await expect.poll(() => drafts.deleted).toBe(1);
  });

  test('changes save on their own after a pause too (the − / + buttons leave no box)', async ({ page }) => {
    const drafts = await openInventory(page);
    await page.getByTestId('inventory-start').click();
    await row(page, 'Campari').getByTestId('count-full-plus').click();
    await row(page, 'Campari').getByTestId('count-full-plus').click();
    await expect.poll(() => drafts.saved.at(-1)?.entries).toMatchObject({ cam: { full: '2' } });
  });

  test('a count saved in the account carries on here, as on another phone', async ({ page }) => {
    await openInventory(page, [], {
      date: '2026-12-14',
      note: 'Monday close',
      entries: { bt: { full: '7', partial: 0.3, received: '' } },
      changedAt: Date.now(),
    });
    await expect(page.getByTestId('inventory-start')).toHaveText('Continue your count');
    await expect(page.getByTestId('inventory-draft-note')).toContainText('saved to your account');
    await page.getByTestId('inventory-start').click();
    await expect(row(page, 'Buffalo Trace').getByTestId('count-full')).toHaveValue('7');
    await expect(row(page, 'Buffalo Trace').getByTestId('count-partial')).toHaveValue('0.3');
    await expect(page.getByTestId('count-note')).toHaveValue('Monday close');
  });

  test("if the account can't be reached, the count is kept on the phone and says so", async ({ page }) => {
    await openInventory(page);
    await page.route(`https://${ref}.supabase.co/rest/v1/count_drafts**`, (r) =>
      r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.abort('internetdisconnected'),
    );
    await page.getByTestId('inventory-start').click();
    await row(page, 'Buffalo Trace').getByTestId('count-full').fill('2');
    await row(page, 'Buffalo Trace').getByTestId('count-full').blur();
    await expect(page.getByTestId('count-autosave')).toContainText('kept on this phone for now');
  });

  test('drinks sold typed by hand save when the box is left', async ({ page }) => {
    const line = { itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full: 3, partial: 0, received: 0 };
    const counts: CountRow[] = [
      { id: 'a', counted_at: '2026-11-17T17:00:00.000Z', note: '', lines: [line], sales: [] },
      { id: 'b', counted_at: '2026-11-24T17:00:00.000Z', note: '', lines: [{ ...line, full: 1 }], sales: [] },
    ];
    await openInventory(page, counts);
    await page.getByTestId('sales-shortcut-open').click();
    await page.getByTestId('sales-manual-toggle').click();
    await page.getByLabel('Buffalo Trace sold').fill('25');
    await page.getByTestId('sales-card').locator('h4').click();
    await expect(page.getByTestId('sales-status')).toHaveText('Saved automatically. Variance below is updated.');
    expect(counts.find((c) => c.id === 'b')?.sales).toEqual([{ key: 'item:bt', name: 'Buffalo Trace', sold: 25 }]);
  });
});

test.describe('Autosave: invoices', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const READ = {
    vendor: 'Southern Glazer’s',
    invoiceDate: '12/14/2026',
    lines: [
      { id: 'l1', name: 'Buffalo Trace Bourbon', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, units_per_case: null, cost: 27.75, quantity: 6, note: '', include: true },
      { id: 'l2', name: "Tito's Handmade Vodka", category: 'spirit', type: 'Vodka', format: 'bottle', size_ml: 1750, units_per_case: null, cost: 32.5, quantity: 3, note: '', include: true },
    ],
  };
  const PDF = { name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fake invoice') };

  test('a tap outside the box keeps the invoice being checked; closing and reopening picks up where it was', async ({ page }) => {
    let reads = 0;
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (r) => r.fulfill({ json: [] }));
    await page.route('**/api/invoices/read', (r) => {
      reads++;
      return r.fulfill({ json: READ });
    });
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-file').setInputFiles(PDF);
    await expect(page.getByTestId('invoice-review')).toContainText('2 lines');

    // Fix a price, then tap the page outside the box: the box stays, with the change.
    await page.getByLabel('Line 2 price').fill('31.99');
    await page.getByTestId('invoice-backdrop').click({ position: { x: 5, y: 5 } });
    await expect(page.getByTestId('invoice-review')).toBeVisible();
    await expect(page.getByLabel('Line 2 price')).toHaveValue('31.99');

    // Closed on purpose and opened again: the same invoice, with the change, and no second read.
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('invoice-dialog')).toHaveCount(0);
    await page.getByTestId('invoice-open').click();
    await expect(page.getByTestId('invoice-resumed')).toContainText('Picked up where you left off');
    await expect(page.getByLabel('Line 2 price')).toHaveValue('31.99');
    expect(reads).toBe(1);

    // Saved: next time the scanner starts fresh.
    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-done')).toBeVisible();
    await page.getByTestId('invoice-close').click();
    await page.getByTestId('invoice-open').click();
    await expect(page.getByTestId('invoice-file')).toBeAttached();
    await expect(page.getByTestId('invoice-review')).toHaveCount(0);
  });

  test('before anything is read, a tap outside still closes the box', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-backdrop').click({ position: { x: 5, y: 5 } });
    await expect(page.getByTestId('invoice-dialog')).toHaveCount(0);
  });
});
