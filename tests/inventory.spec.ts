import { test, expect, type Page } from '@playwright/test';
import { mockDeliveries, mockEmptyTables, TEST_VENUE, mockInventory, mockPriceItems, openApp, ref, signInAs, type CountRow, type Row } from './helpers';

/**
 * Inventory (a Pro feature): count the bar, see what it's worth, get an order list, and compare
 * what was used with what was sold. Free for signed-in accounts while billing is off.
 */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, par: 3 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31, par: null },
  { id: 'mod', name: 'Modelo Especial', category: 'beer', type: 'Lager', format: 'keg', size_ml: 58673.84, cost: 189 },
  { id: 'ml', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28 },
];

const row = (page: Page, name: string) => page.locator(`[data-testid="count-row"][data-item="${name}"]`);

async function openInventory(page: Page, rows: Row[], counts: CountRow[] = [], opts: { refuse?: boolean } = {}) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, rows);
  await mockInventory(page, counts, opts);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await openApp(page);
  await page.getByTestId('view-inventory').click();
}

test.describe('Inventory', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('signed out: count a demo bar right away, and the email comes at Save', async ({ page }) => {
    await mockEmptyTables(page);
    let aiCalls = 0;
    await page.route('**/api/inventory/voice', (r) => {
      aiCalls++;
      return r.fulfill({ status: 401, json: { error: 'Sign in first' } });
    });
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await expect(page.getByTestId('inventory-demo')).toContainText('Try it on a demo bar');
    await expect(page.getByTestId('inventory-locked')).toContainText('Count the bar in tenths');
    await expect(page.getByTestId('inventory-email')).toHaveCount(0); // no sign-in box up front
    await expect(page.getByTestId('tab-spirits')).toHaveCount(0); // the calculators are hidden here

    // Count by voice, read right here in the browser.
    await page.getByTestId('voice-transcript').fill("Tito's three and a half. Campari two. Miller Lite two cases and six.");
    await page.getByTestId('voice-read').click();
    await expect(page.getByTestId('voice-review-summary')).toContainText('Heard 3 bottles');
    await page.getByTestId('voice-review-apply').click();
    const row = (name: string) => page.locator(`[data-testid="count-row"][data-item="${name}"]`);
    await expect(row("Tito's Handmade Vodka").getByTestId('count-full')).toHaveValue('3');
    await expect(row("Tito's Handmade Vodka").getByTestId('count-partial')).toHaveValue('0.5');
    await expect(row('Miller Lite').getByTestId('count-partial')).toHaveValue('6');
    // 3.5 × $24 + 2 × $31 + (2 + 6/24) × $28 = $84 + $62 + $63
    await expect(page.getByTestId('count-total')).toHaveText('$209.00');
    expect(aiCalls).toBe(0);

    // Saving asks for the email, with what was just counted.
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('inventory-demo-gate')).toContainText('3 counted, $209.00 on hand');
    await expect(page.getByTestId('inventory-email')).toBeVisible();
  });

  test('during the beta it is free, and says so', async ({ page }) => {
    await openInventory(page, bar());
    await expect(page.getByTestId('inventory-plan')).toHaveText('Pro · free during the beta, until Dec 14');
    await expect(page.getByTestId('inventory-no-counts')).toHaveText('No counts yet. 4 bottles are on your list, ready to count.');
  });

  test('with nothing on the price list, it offers the ways to add bottles, each one a tap away', async ({ page }) => {
    await openInventory(page, []);
    await expect(page.getByTestId('inventory-empty')).toContainText('Add them with + Add a bottle');
    await expect(page.getByTestId('inventory-empty-demo-note')).toContainText('Or keep practising: put the demo bar on your list.');

    await page.getByTestId('inventory-empty-import').click();
    await expect(page.getByTestId('import-link')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto('about:blank');
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('inventory-empty-scan').click();
    await expect(page.getByTestId('invoice-file')).toBeAttached();
    await page.goto('about:blank');
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('inventory-empty-add').click();
    await expect(page.getByTestId('add-bottle-dialog')).toBeVisible();
  });

  test('count the demo signed out, sign in to an empty account, and keep the demo bar with that count', async ({ page }) => {
    // Signed out: the demo, counted by voice.
    await mockEmptyTables(page);
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('voice-transcript').fill("Tito's three and a half. Campari two. Miller Lite two cases and six.");
    await page.getByTestId('voice-read').click();
    await page.getByTestId('voice-review-apply').click();
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('inventory-demo-gate')).toContainText('You can bring this demo count with you');

    // Signed in (a new, empty account): the demo isn't lost.
    const rows: Row[] = [];
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await openInventory(page, rows);
    await expect(page.getByTestId('inventory-empty-demo-note')).toContainText('carry on with the 3 bottles you counted');
    await page.getByTestId('inventory-empty-demo').click();

    // The 11 demo bottles are on the list, and the count picks up where it was.
    await expect(row(page, "Tito's Handmade Vodka").getByTestId('count-full')).toHaveValue('3');
    await expect(row(page, "Tito's Handmade Vodka").getByTestId('count-partial')).toHaveValue('0.5');
    await expect(row(page, 'Miller Lite').getByTestId('count-partial')).toHaveValue('6');
    await expect(page.getByTestId('count-total')).toHaveText('$209.00');
    expect(rows).toHaveLength(11);
    expect(rows.every((r) => !String(r.id).startsWith('demo-'))).toBe(true);
  });

  test('keeping the demo bar with no demo count just puts the bottles on the list', async ({ page }) => {
    const rows: Row[] = [];
    await openInventory(page, rows);
    await expect(page.getByTestId('inventory-empty-demo')).toHaveText('Keep the demo bar');
    await page.getByTestId('inventory-empty-demo').click();
    await expect(page.getByTestId('inventory-no-counts')).toHaveText('No counts yet. 11 bottles are on your list, ready to count.');
  });

  test('count the bar: tenths, kegs, cases with loose cans, a par; then value and the order list', async ({ page }) => {
    const rows = bar();
    const counts: CountRow[] = [];
    await openInventory(page, rows, counts);
    await page.getByTestId('inventory-start').click();

    const bt = row(page, 'Buffalo Trace');
    await bt.getByTestId('count-full-plus').click();
    await bt.getByTestId('count-partial').selectOption('0.4');
    await expect(bt.getByTestId('count-row-value')).toHaveText('$37.80'); // 1.4 × $27

    await row(page, 'Modelo Especial').getByTestId('count-full').fill('1');
    await row(page, 'Modelo Especial').getByTestId('count-partial').selectOption('0.5');
    await row(page, 'Miller Lite').getByTestId('count-full').fill('2');
    await row(page, 'Miller Lite').getByTestId('count-partial').fill('6'); // loose cans
    await expect(row(page, 'Miller Lite').getByTestId('count-row-value')).toHaveText('$63.00'); // 2.25 cases × $28

    // A par set while counting saves to the price list.
    await row(page, 'Campari').getByTestId('count-par').fill('2');
    await row(page, 'Campari').getByTestId('count-par').blur();
    await expect.poll(() => rows.find((r) => r.id === 'cam')?.par).toBe(2);

    await expect(page.getByTestId('count-total')).toHaveText('$384.30');
    await page.getByTestId('count-save').click();

    await expect(page.getByTestId('count-value-total')).toHaveText('$384.30');
    await expect(page.getByTestId('count-value-spirit')).toHaveText('$37.80');
    await expect(page.getByTestId('count-value-beer')).toHaveText('$346.50');
    await expect(page.getByTestId('order-row')).toHaveCount(2);
    await expect(page.getByTestId('order-row').filter({ hasText: 'Buffalo Trace' }).getByTestId('order-qty')).toHaveText('Order 2 bottles');
    await expect(page.getByTestId('order-row').filter({ hasText: 'Campari' }).getByTestId('order-qty')).toHaveText('Order 2 bottles');
    await expect(page.getByTestId('variance-needs-two')).toBeVisible();

    // Send the order to a rep: copied as text, no prices; Email opens the mail app with it filled in.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.getByTestId('order-copy').click();
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
    if (copied !== null) {
      await expect(page.getByTestId('order-copy')).toHaveText('Copied');
      expect(copied).toContain('Spirits\n- Buffalo Trace: 2 bottles\n- Campari: 2 bottles');
      expect(copied).not.toContain('$');
    }
    const mail = await page.getByTestId('order-email').getAttribute('href');
    expect(decodeURIComponent(mail!)).toContain('- Buffalo Trace: 2 bottles');

    // What was saved: every bottle, with the day's price and size.
    expect(counts).toHaveLength(1);
    expect(counts[0].lines).toHaveLength(4);
    expect(counts[0].lines).toContainEqual(expect.objectContaining({ itemId: 'ml', full: 2, partial: 6, cost: 28, unitsPerCase: 24 }));
  });

  test('the order list splits by the vendor that last delivered each bottle, one message per rep', async ({ page }) => {
    const rows = bar().map((r) => (r.id === 'cam' ? { ...r, par: 2 } : r));
    await openInventory(page, rows, []);
    await mockDeliveries(page, [
      { price_item_id: 'bt', units: 1, vendor: 'RNDC', received_at: '2026-10-01T15:00:00Z' },
      { price_item_id: 'bt', units: 1, vendor: "Southern Glazer's", received_at: '2026-11-01T15:00:00Z' },
    ]);
    await page.getByTestId('inventory-start').click();
    await row(page, 'Buffalo Trace').getByTestId('count-full').fill('1');
    await page.getByTestId('count-save').click();

    const groups = page.getByTestId('order-vendor');
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0).locator('h5')).toHaveText("Southern Glazer's · 1 item");
    await expect(groups.nth(0).getByTestId('order-row')).toContainText(['Buffalo Trace']);
    await expect(groups.nth(1).locator('h5')).toContainText('No vendor yet · 1 item');
    await expect(groups.nth(1).getByTestId('order-row')).toContainText(['Campari']);
    const mail = decodeURIComponent((await groups.nth(0).getByTestId('order-email').getAttribute('href'))!);
    expect(mail).toContain('- Buffalo Trace: 2 bottles');
    expect(mail).not.toContain('Campari');
  });

  test('Enter goes down the column: a full count, then the next bottle\'s full box, and off the last one', async ({ page }) => {
    await openInventory(page, bar(), []);
    await page.getByTestId('inventory-start').click();
    const fulls = page.getByTestId('count-sheet').locator('input[data-enter-next="full"]');
    const n = await fulls.count();
    expect(n).toBeGreaterThan(2);
    await expect(fulls.first()).toHaveAttribute('enterkeyhint', 'next');
    await fulls.nth(0).fill('2');
    await fulls.nth(0).press('Enter');
    await expect(fulls.nth(1)).toBeFocused();
    await page.keyboard.type('1');
    await page.keyboard.press('Enter');
    await expect(fulls.nth(2)).toBeFocused();
    await expect(fulls.nth(0)).toHaveValue('2');
    await expect(fulls.nth(1)).toHaveValue('1');
    await fulls.nth(n - 1).press('Enter');
    await expect(fulls.nth(n - 1)).not.toBeFocused();
    // Received runs on its own column.
    const received = page.getByTestId('count-received');
    await received.nth(0).press('Enter');
    await expect(received.nth(1)).toBeFocused();
  });

  test('print a blank count sheet to count on paper: every bottle by category, Par, and empty Full and Open boxes', async ({ page }) => {
    await openInventory(page, bar());
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('inventory-print-sheet').click()]);
    const day = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    expect(file.suggestedFilename()).toBe(`${TEST_VENUE.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-count-sheet-${day}.pdf`);
    const pdf = (await (await import('node:fs/promises')).readFile(await file.path())).toString('latin1');
    expect(pdf.startsWith('%PDF')).toBe(true);
    for (const text of ['Buffalo Trace', 'Campari', 'Modelo Especial', 'Miller Lite', 'Spirits', 'Beer', 'Counted by']) expect(pdf).toContain(`(${text}`);
    // No costs on a sheet for whoever is counting.
    expect(pdf).not.toContain('$27');
  });

  test('a half-done count is kept on the device through a refresh', async ({ page }) => {
    await openInventory(page, bar());
    await page.getByTestId('inventory-start').click();
    await row(page, 'Buffalo Trace').getByTestId('count-full').fill('5');
    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor();
    await page.getByTestId('view-inventory').click();
    await expect(page.getByTestId('inventory-start')).toHaveText('Continue your count');
    await page.getByTestId('inventory-start').click();
    await expect(row(page, 'Buffalo Trace').getByTestId('count-full')).toHaveValue('5');
  });

  test('variance: used since the last count vs what the drinks sold explain', async ({ page }) => {
    const last: CountRow = {
      id: 'prev',
      counted_at: '2026-11-24T17:00:00.000Z',
      note: '',
      lines: [{ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full: 3, partial: 0, received: 0 }],
      sales: [],
    };
    const counts = [last];
    await openInventory(page, bar(), counts);
    await page.getByTestId('inventory-start').click();
    await row(page, 'Buffalo Trace').getByTestId('count-full').fill('1');
    await row(page, 'Buffalo Trace').getByTestId('count-received').fill('1');
    await page.getByTestId('count-save').click();

    // The sales card is at the top of the new count, before the money and the order list.
    await expect(page.getByTestId('sales-card')).toBeVisible();
    await expect(page.getByTestId('sales-card-status')).toHaveText('Not added yet');
    await expect(page.getByTestId('variance-needs-sales')).toBeVisible();

    // 3 + 1 received − 1 = 3 bottles used. 25 pours of 1.5 oz explain 1.48 of them.
    await page.getByTestId('sales-manual-toggle').click();
    await page.getByLabel('Buffalo Trace sold').fill('25');
    await page.getByTestId('sales-save').click();
    // Leaving the box for the button already saves it (autosave); either way it's saved.
    await expect(page.getByTestId('sales-status')).toContainText('Variance below is updated.');

    await expect(page.getByTestId('variance-used')).toHaveText('$81.00');
    await expect(page.getByTestId('variance-expected')).toHaveText('$39.92');
    await expect(page.getByTestId('variance-gap')).toHaveText('$41.08');
    await expect(page.getByTestId('variance-row')).toHaveCount(1);
    expect(counts.find((c) => c.id !== 'prev')?.sales).toEqual([{ key: 'item:bt', name: 'Buffalo Trace', sold: 25 }]);
  });

  test('if the database requires Pro, saving says so plainly', async ({ page }) => {
    await openInventory(page, bar(), [], { refuse: true });
    await page.getByTestId('inventory-start').click();
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('count-error')).toHaveText('Inventory is part of Shakewise Pro. Upgrade to save counts.');
  });
});

test.describe('Finding the POS sales upload', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const count = (id: string, day: string, sales: CountRow['sales'] = []): CountRow => ({
    id,
    counted_at: `2026-11-${day}T17:00:00.000Z`,
    note: '',
    lines: [{ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full: 3, partial: 0, received: 0 }],
    sales,
  });

  test('the toolbar button opens the latest count at its sales card', async ({ page }) => {
    await openInventory(page, bar(), [count('a', '17'), count('b', '24')]);
    await page.getByTestId('view-costing').click();
    await page.getByTestId('sales-open').click();

    await expect(page.getByTestId('inventory-view')).toBeVisible();
    await expect(page.getByTestId('count-results-date')).toContainText('Nov 24');
    await expect(page.getByTestId('sales-card')).toBeInViewport();
    await expect(page.getByTestId('sales-upload')).toBeVisible();
  });

  test('Inventory shows the sales report up top, with what is entered so far', async ({ page }) => {
    await openInventory(page, bar(), [count('a', '17'), count('b', '24', [{ key: 'item:bt', name: 'Buffalo Trace', sold: 25 }])]);
    await expect(page.getByTestId('sales-shortcut')).toContainText('1 drink entered');
    await expect(page.getByTestId('sales-shortcut-open')).toHaveText('See or replace sales');
    await page.getByTestId('sales-shortcut-open').click();
    await expect(page.getByTestId('sales-card-status')).toHaveText('1 drink entered');
    await expect(page.getByLabel('Buffalo Trace sold')).toHaveValue('25');
  });

  test('with no count yet, the sales card is there; sales typed now go on the next count', async ({ page }) => {
    const counts: CountRow[] = [];
    await openInventory(page, bar(), counts);
    await expect(page.getByTestId('pending-sales')).toContainText('Sales from your POS');
    await expect(page.getByTestId('pending-sales-status')).toHaveText('Not added yet');
    await expect(page.getByTestId('sales-upload')).toBeVisible();

    await page.getByTestId('pending-sales-manual-toggle').click();
    await page.getByLabel('Buffalo Trace sold').fill('25');
    await page.getByLabel('Campari sold').focus(); // tapping off the box keeps it
    await expect(page.getByTestId('pending-sales-status')).toHaveText('1 drink kept for your next count');
    await expect(page.getByTestId('inventory-start')).toHaveText('Start a count');

    // Discarding a count keeps the sales waiting; saving one puts them on it.
    await page.getByTestId('inventory-start').click();
    await expect(page.getByTestId('count-sales-note')).toContainText('1 drink from your POS sales go on this count');
    await page.getByTestId('count-cancel').click();
    await expect(page.getByTestId('pending-sales-status')).toHaveText('1 drink kept for your next count');
    await page.getByTestId('inventory-start').click();
    await row(page, 'Buffalo Trace').getByTestId('count-full').fill('2');
    await page.getByTestId('count-save').click();
    await expect(page.getByTestId('count-results')).toBeVisible();
    expect(counts[0].sales).toEqual([{ key: 'item:bt', name: 'Buffalo Trace', sold: 25 }]);
  });

  test('with one count, the sales card is there for the period since it, and the toolbar button brings it into view', async ({ page }) => {
    await openInventory(page, bar(), [count('a', '24')]);
    await expect(page.getByTestId('pending-sales')).toContainText('Nov 24');
    await page.getByTestId('view-costing').click();
    await page.getByTestId('sales-open').click();
    await expect(page.getByTestId('pending-sales')).toBeInViewport();
  });

  test('signed out, the toolbar button opens a sales card with the sign-in, in view (it used to only switch screens, which looked like nothing happened)', async ({ page }) => {
    await mockEmptyTables(page);
    await openApp(page);
    await page.getByTestId('sales-open').click();
    await expect(page.getByTestId('inventory-demo')).toBeVisible();
    await expect(page.getByTestId('inventory-demo-sales')).toContainText('Sales from your POS');
    await expect(page.getByTestId('inventory-demo-sales')).toBeInViewport();
    await expect(page.getByTestId('inventory-sales-sign-in-email')).toBeVisible();
    await expect(page.getByTestId('inventory-locked')).toContainText('Variance');

    // Pressed again from further down Inventory: the card comes back into view.
    await page.getByTestId('inventory-locked').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('inventory-demo-sales')).not.toBeInViewport();
    await page.getByTestId('sales-open').click();
    await expect(page.getByTestId('inventory-demo-sales')).toBeInViewport();
  });

  test('signed out, opening Inventory itself shows the demo without the sales card', async ({ page }) => {
    await mockEmptyTables(page);
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await expect(page.getByTestId('inventory-demo')).toBeVisible();
    await expect(page.getByTestId('inventory-demo-sales')).toHaveCount(0);
  });
});

test.describe('Inventory once billing is on', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  async function withBilling(page: Page, subscription: unknown[]) {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await mockInventory(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (r) => r.fulfill({ json: [] }));
    await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: subscription }));
    await openApp(page, '/?billing=preview');
    await page.getByTestId('view-inventory').click();
  }

  test('without Pro: a preview and the free trial, no counting', async ({ page }) => {
    await withBilling(page, []);
    await expect(page.getByTestId('inventory-locked')).toBeVisible();
    await expect(page.getByTestId('inventory-upgrade')).toHaveText('Start 30-day free trial · then $29/month per venue');
    await expect(page.getByTestId('inventory-start')).toHaveCount(0);
  });

  test('Pro ended: Upgrade, with no second trial', async ({ page }) => {
    await withBilling(page, [{ user_id: '00000000-0000-0000-0000-000000000001', venue_id: TEST_VENUE.id, status: 'canceled', cancel_at_period_end: false, current_period_end: null, cancel_at: null }]);
    await expect(page.getByTestId('inventory-upgrade')).toHaveText('Upgrade to Pro · $29/month per venue');
  });

  test('with Pro: counting works', async ({ page }) => {
    await withBilling(page, [{ user_id: '00000000-0000-0000-0000-000000000001', venue_id: TEST_VENUE.id, status: 'active', cancel_at_period_end: false, current_period_end: null, cancel_at: null }]);
    await expect(page.getByTestId('inventory-plan')).toHaveText('Pro');
    await expect(page.getByTestId('inventory-start')).toBeVisible();
  });
});
