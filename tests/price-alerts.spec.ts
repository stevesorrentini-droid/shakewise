import { test, expect, type Page, type Route } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/**
 * Price-rise alerts (Pro): after an invoice raises a bottle's cost, the "Saved" screen lists the
 * drinks it pushed over target and sets the fixing price in one tap. The AI is mocked.
 */

type CocktailRow = { id: string; name: string; ingredients: unknown[]; sell_price: number | null; target_pct: number | null };

// 2 oz of Buffalo Trace at $11, target 20%: 19.0% at $26.50 a bottle, 20.3% at $28.25.
const oldFashioned = (): CocktailRow => ({
  id: '22222222-2222-4222-8222-222222222222',
  name: 'House Old Fashioned',
  ingredients: [{ id: 'r1', name: 'Buffalo Trace', quantity: '2', unit: 'oz', price: '26.5', size: '750', buyUnit: 'ml', priceItemId: 'bt' }],
  sell_price: 11,
  target_pct: 20,
});

const invoiceLine = (cost: number) => ({
  id: 'l1', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, units_per_case: null, cost, quantity: 6, note: '', include: true,
});

async function mockCocktails(page: Page, rows: CocktailRow[]) {
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: rows });
    if (req.method() === 'POST') {
      for (const r of req.postDataJSON() as CocktailRow[]) {
        const i = rows.findIndex((x) => x.id === r.id);
        if (i >= 0) rows[i] = r;
        else rows.push(r);
      }
      return route.fulfill({ status: 201, json: [] });
    }
    return route.fulfill({ status: 204 });
  });
}

async function scan(page: Page, rows: Row[], cocktails: CocktailRow[], cost: number, opts: { billing?: boolean } = {}) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, rows);
  await mockCocktails(page, cocktails);
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
  await page.route('**/api/invoices/read', (route) =>
    route.fulfill({ json: { vendor: 'Southern Glazer’s', invoiceDate: '', lines: [invoiceLine(cost)] } }),
  );
  await openApp(page, opts.billing ? '/?billing=preview' : '/');
}

async function scanAndSave(page: Page) {
  await page.getByTestId('invoice-open').click();
  await page.getByTestId('invoice-file').setInputFiles({ name: 'inv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
  await page.getByTestId('invoice-save').click();
  await expect(page.getByTestId('invoice-summary')).toHaveText('Saved 1 to your price list: 1 price update.');
}

const bt = (o: Partial<Row> = {}): Row => ({ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, menu_price: null, ...o });

test.describe('Price-rise alerts', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a cocktail pushed over target is shown with the price that fixes it, and one tap sets it', async ({ page }) => {
    const cocktails = [oldFashioned()];
    await scan(page, [bt()], cocktails, 28.25);
    await scanAndSave(page);

    const alerts = page.getByTestId('invoice-alerts');
    await expect(alerts.getByTestId('invoice-alerts-rises')).toHaveText('Cost went up on Buffalo Trace.');
    await expect(alerts.getByTestId('invoice-alerts-headline')).toHaveText('1 drink now over target');
    await expect(alerts.getByTestId('invoice-alerts-name')).toHaveText(['House Old Fashioned']);
    await expect(alerts.getByTestId('invoice-alerts-detail')).toHaveText('19.0% → 20.3% at $11.00 · target 20% · Buffalo Trace');
    await expect(alerts.getByTestId('invoice-alerts-others')).toHaveText(
      '1 drink cost more but has no menu price yet: add it on Menu check-up.',
    );

    await alerts.getByTestId('invoice-alerts-fix').click();
    await expect(alerts.getByTestId('invoice-alerts-fixed')).toHaveText('Now $11.25 ✓');
    expect(cocktails[0].sell_price).toBe(11.25);
  });

  test('a bottle\'s own pour gets the same one-tap fix', async ({ page }) => {
    const rows = [bt({ menu_price: 9 })];
    await scan(page, rows, [], 40);
    await scanAndSave(page);
    const alerts = page.getByTestId('invoice-alerts');
    await expect(alerts.getByTestId('invoice-alerts-name')).toHaveText(['Buffalo Trace']);
    await alerts.getByTestId('invoice-alerts-fix').click();
    await expect(alerts.getByTestId('invoice-alerts-fixed')).toContainText('Now $');
    await expect.poll(() => rows[0].menu_price).toBeGreaterThan(9);
    expect(rows[0].cost).toBe(40);
  });

  test('a rise that keeps every drink on target says so', async ({ page }) => {
    await scan(page, [bt()], [{ ...oldFashioned(), sell_price: 20 }], 28.25);
    await scanAndSave(page);
    await expect(page.getByTestId('invoice-alerts-all-good')).toHaveText('Every drink using it is still on target.');
    await expect(page.getByTestId('invoice-alerts-line')).toHaveCount(0);
  });

  test('no rise, no alert', async ({ page }) => {
    await scan(page, [bt()], [oldFashioned()], 25);
    await scanAndSave(page);
    await expect(page.getByTestId('invoice-alerts')).toHaveCount(0);
  });

  test('the Cocktails tab shows the fixed price straight away (it reloads, so it can\'t save the old one back)', async ({ page }) => {
    await scan(page, [bt()], [oldFashioned()], 28.25);
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-sell-price-input')).toHaveValue('11');
    await scanAndSave(page);
    await page.getByTestId('invoice-alerts-fix').click();
    await expect(page.getByTestId('invoice-alerts-fixed')).toBeVisible();
    await page.getByTestId('invoice-close').click();
    await expect(page.getByTestId('cocktail-sell-price-input')).toHaveValue('11.25');
  });

  test('billing on, not Pro: it says how many drinks, and offers the upgrade instead of naming them', async ({ page }) => {
    await scan(page, [bt()], [oldFashioned()], 28.25, { billing: true });
    await scanAndSave(page);
    await expect(page.getByTestId('invoice-alerts-locked')).toContainText('These price rises pushed 1 drink over your target cost.');
    await expect(page.getByTestId('invoice-alerts-upgrade')).toBeVisible();
    await expect(page.getByText('House Old Fashioned')).toHaveCount(0);
  });
});
