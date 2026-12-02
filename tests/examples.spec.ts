import { test, expect, type Page, type Route } from '@playwright/test';
import { exampleOldFashioned, toCocktailRow, type CocktailRow } from '../src/lib/cocktails';
import { mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/**
 * Example bottles are for getting started. Once you have bottles of your own in a category
 * (added, imported or scanned), that category's examples go away: in its tab and in the
 * cocktail builder. Other categories keep theirs until you add to them too.
 */

const buffalo: Row = { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, menu_price: 12 };

async function signedIn(page: Page, rows: Row[]) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, rows);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await openApp(page);
}

test.describe('Examples step aside once you have your own bottles', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('with a spirit of your own, the Spirits tab shows only yours and opens on it; Wine keeps its examples', async ({ page }) => {
    await signedIn(page, [buffalo]);

    await expect(page.getByTestId('my-bottle-item')).toHaveCount(1);
    await expect(page.getByTestId('spirit-item')).toHaveCount(0);
    await expect(page.getByTestId('my-price-list')).not.toContainText('Examples');
    await expect(page.getByTestId('calc-spirit-name')).toHaveText('Buffalo Trace');
    await expect(page.getByTestId('bottle-cost-input')).toHaveValue('26.5');
    // Type chips come from your bottles only.
    await expect(page.getByTestId('type-filter')).toHaveText(['Bourbon']);

    await page.getByTestId('tab-wine').click();
    await expect(page.getByTestId('my-bottle-item')).toHaveCount(0);
    await expect(page.getByTestId('spirit-item').first()).toBeVisible();
    await expect(page.getByTestId('my-price-list')).toContainText('Examples');
  });

  test('searching your bottles never brings the examples back', async ({ page }) => {
    await signedIn(page, [buffalo]);
    await page.getByTestId('spirit-search').fill('vodka');
    await expect(page.getByTestId('spirit-item')).toHaveCount(0);
    await expect(page.getByText('No spirits match.')).toBeVisible();
  });

  test('saving an example at your price: it becomes yours, keeps your price, and the other examples go', async ({ page }) => {
    await signedIn(page, []);
    await page.getByTestId('spirit-item').filter({ hasText: "Tito's" }).click();
    await page.getByTestId('bottle-cost-input').fill('21.99');
    await page.getByTestId('save-bottle-button').click();

    await expect(page.getByTestId('save-bottle-message')).toHaveText('Saved to your price list.');
    await expect(page.getByTestId('spirit-item')).toHaveCount(0);
    await expect(page.getByTestId('calc-spirit-name')).toHaveText("Tito's");
    await expect(page.getByTestId('bottle-cost-input')).toHaveValue('21.99');
    await expect(page.getByTestId('save-bottle-button')).toHaveText('Update price');
  });

  test('removing your last wine brings the wine examples back', async ({ page }) => {
    await signedIn(page, [{ id: 'w1', name: 'House Pinot', category: 'wine', type: 'Red', format: 'bottle', size_ml: 750, cost: 14, menu_price: 12 }]);
    await page.getByTestId('tab-wine').click();
    await expect(page.getByTestId('spirit-item')).toHaveCount(0);
    await expect(page.getByTestId('calc-spirit-name')).toHaveText('House Pinot');

    await page.getByTestId('delete-bottle-button').click();
    await expect(page.getByTestId('my-bottle-item')).toHaveCount(0);
    await expect(page.getByTestId('spirit-item').first()).toBeVisible();
    await expect(page.getByTestId('calc-spirit-name')).not.toHaveText('House Pinot');
  });

  test('removing one of two keeps the examples away and opens your other bottle', async ({ page }) => {
    await signedIn(page, [buffalo, { ...buffalo, id: 'mm', name: "Maker's Mark", cost: 29 }]);
    await page.getByTestId('my-bottle-item').filter({ hasText: 'Buffalo Trace' }).click();
    await page.getByTestId('delete-bottle-button').click();
    await expect(page.getByTestId('my-bottle-item')).toHaveCount(1);
    await expect(page.getByTestId('calc-spirit-name')).toHaveText("Maker's Mark");
    await expect(page.getByTestId('spirit-item')).toHaveCount(0);
  });

  test('the cocktail builder offers examples only for categories you have no bottles in', async ({ page }) => {
    await signedIn(page, [buffalo]);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('new-cocktail').click();
    const groups = await page
      .getByTestId('add-bottle-to-cocktail')
      .locator('optgroup')
      .evaluateAll((els) => els.map((el) => el.getAttribute('label')));
    expect(groups).toContain('Your spirits');
    expect(groups.some((g) => g?.startsWith('Example spirits'))).toBe(false);
    expect(groups.some((g) => g?.startsWith('Example wine'))).toBe(true);
  });

  test('signed out: adding your first spirit hides the spirit examples too', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('spirit-item').first()).toBeVisible();
    await page.getByTestId('add-bottle-open').click();
    await page.getByTestId('add-name').fill('Buffalo Trace');
    await page.getByTestId('add-cost').fill('26.50');
    await page.getByTestId('add-save').click();
    await expect(page.getByTestId('calc-spirit-name')).toHaveText('Buffalo Trace');
    await expect(page.getByTestId('spirit-item')).toHaveCount(0);
  });
});

const negroni: CocktailRow = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'House Negroni',
  ingredients: [{ id: 'a', name: 'Gin', quantity: '1', unit: 'oz', price: '30', size: '1', buyUnit: 'L' }],
  sell_price: 13,
  target_pct: 20,
};

/** The cocktails table: saves and deletes change the rows; DELETE also records which id it removed. */
async function mockCocktails(page: Page, rows: CocktailRow[]) {
  const deleted: string[] = [];
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: rows });
    if (req.method() === 'DELETE') {
      const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '') ?? '';
      deleted.push(id);
      rows.splice(rows.findIndex((r) => r.id === id), 1);
      return route.fulfill({ status: 204 });
    }
    for (const r of req.postDataJSON() as CocktailRow[]) {
      const i = rows.findIndex((x) => x.id === r.id);
      if (i >= 0) rows[i] = r;
      else rows.push(r);
    }
    return route.fulfill({ status: 201, json: [] });
  });
  return deleted;
}

test.describe('The example cocktail steps aside once you have your own', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('signed out: your first new cocktail replaces the example, and it stays gone after a refresh', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-item-name')).toHaveText(['Old Fashioned (example)']);

    await page.getByTestId('new-cocktail').click();
    await expect(page.getByTestId('cocktail-item-name')).toHaveText(['New cocktail']);

    await page.reload();
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-item-name')).toHaveText(['New cocktail']);
  });

  test('an example you changed is yours, so it stays', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('cocktail-name').fill('House Old Fashioned');
    await page.getByTestId('new-cocktail').click();
    await expect(page.getByTestId('cocktail-item-name')).toHaveText(['House Old Fashioned', 'New cocktail']);
  });

  test('signed in: an example saved in the account is hidden next to your cocktails, and removed on your next edit', async ({ page }) => {
    const example = toCocktailRow(exampleOldFashioned());
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
    const deleted = await mockCocktails(page, [example, negroni]);
    await openApp(page);

    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-item-name')).toHaveText(['House Negroni']);
    await page.getByTestId('cocktail-name').fill('House Negroni No. 2');
    await expect.poll(() => deleted).toEqual([example.id]);
    await expect(page.getByTestId('cocktail-sync-status')).toHaveText('Saved to your account.');

    await page.getByTestId('tab-menu').click();
    await expect(page.getByTestId('menu-line-name').filter({ hasText: 'Old Fashioned (example)' })).toHaveCount(0);
    await expect(page.getByTestId('menu-line-name').filter({ hasText: 'House Negroni No. 2' })).toHaveCount(1);
  });

  test('Menu check-up hides the example too', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
    await mockCocktails(page, [toCocktailRow(exampleOldFashioned()), negroni]);
    await openApp(page);
    await page.getByTestId('tab-menu').click();
    await expect(page.getByTestId('menu-line-name').filter({ hasText: 'House Negroni' })).toHaveCount(1);
    await expect(page.getByTestId('menu-line-name').filter({ hasText: 'Old Fashioned (example)' })).toHaveCount(0);
  });
});
