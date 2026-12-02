import { test, expect, type Page } from '@playwright/test';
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
