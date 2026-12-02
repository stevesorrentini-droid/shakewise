import { test, expect, type Page } from '@playwright/test';
import { openApp, ref } from './helpers';

/**
 * House-made ingredients and batches (free): make a syrup with a yield, use it in a cocktail,
 * and the cocktail's cost follows it. Signed out, so it all runs on this device.
 */

async function makeSyrup(page: Page) {
  await page.getByTestId('tab-cocktails').click();
  await page.getByTestId('new-house-made').click();
  await page.getByTestId('cocktail-name').fill('Demerara syrup');
  // 16 oz of sugar from a $4, 32 oz bag, and 16 oz of water: $2.00 a batch.
  await page.getByLabel('Ingredient 1 name').fill('Demerara sugar');
  await page.getByLabel('Ingredient 1 amount').fill('16');
  await page.getByLabel('Ingredient 1 price').fill('4');
  await page.getByLabel('Ingredient 1 purchase size').fill('32');
  await page.getByLabel('Ingredient 1 purchase unit').selectOption('oz');
  await page.getByTestId('add-ingredient').click();
  await page.getByLabel('Ingredient 2 name').fill('Water');
  await page.getByLabel('Ingredient 2 amount').fill('16');
  await page.getByLabel('Ingredient 2 price').fill('0');
  await page.getByLabel('Ingredient 2 purchase size').fill('1');
  await page.getByLabel('Ingredient 2 purchase unit').selectOption('L');
}

test.describe('House-made ingredients and batches', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a syrup: what a batch costs and what an ounce costs', async ({ page }) => {
    await openApp(page);
    await makeSyrup(page);
    await expect(page.getByTestId('house-made-yield')).toHaveValue('1');
    await expect(page.getByTestId('house-made-yield-unit')).toHaveValue('L');
    await expect(page.getByTestId('house-made-cost')).toHaveText('$2.00');
    await expect(page.getByTestId('house-made-per-oz')).toHaveText('$0.06');
    // Makes a quart instead: an ounce costs a little more.
    await page.getByTestId('house-made-yield-unit').selectOption('qt');
    await expect(page.getByTestId('house-made-per-oz')).toHaveText('$0.06');
    await page.getByTestId('house-made-yield').fill('0.25');
    await expect(page.getByTestId('house-made-per-oz')).toHaveText('$0.25'); // $2 for 8 oz
    // A house-made recipe has no menu price: it isn't sold on its own.
    await expect(page.getByTestId('cocktail-sell-price-input')).toHaveCount(0);
    await expect(page.getByTestId('house-made-item-name')).toHaveText(['Demerara syrup']);
  });

  test('used in a cocktail, it follows the syrup\'s cost', async ({ page }) => {
    await openApp(page);
    await makeSyrup(page);

    // The example Old Fashioned is still here (a syrup isn't a cocktail of your own).
    await page.getByTestId('cocktail-item-name').filter({ hasText: 'Old Fashioned (example)' }).click();
    const before = await page.getByTestId('cocktail-cost-per-serving').textContent();
    await page.getByLabel('Ingredient 2: choose a bottle').selectOption({ label: 'Demerara syrup · $0.06/oz' });
    await expect(page.getByTestId('linked-house-made')).toHaveText(/Your house-made Demerara syrup/);
    const linked = await page.getByTestId('cocktail-cost-per-serving').textContent();
    expect(linked).not.toBe(before);

    // Sugar doubles in price: the cocktail costs more, with no edit to the cocktail.
    await page.getByTestId('house-made-item-name').click();
    await page.getByLabel('Ingredient 1 price').fill('8');
    await expect(page.getByTestId('house-made-cost')).toHaveText('$4.00');
    await page.getByTestId('cocktail-item-name').filter({ hasText: 'Old Fashioned' }).click();
    await expect(page.getByTestId('cocktail-cost-per-serving')).not.toHaveText(linked as string);
  });

  test('a house-made recipe can\'t use another one (no loops), and Menu check-up lists only drinks', async ({ page }) => {
    await openApp(page);
    await makeSyrup(page);
    await page.getByTestId('new-house-made').click();
    const options = await page.getByTestId('add-bottle-to-cocktail').locator('option').allTextContents();
    expect(options.some((o) => o.includes('Demerara syrup'))).toBe(false);

    await page.getByTestId('tab-menu').click();
    await expect(page.getByTestId('menu-line-name').filter({ hasText: 'Demerara syrup' })).toHaveCount(0);
    await expect(page.getByTestId('menu-line-name').filter({ hasText: 'Old Fashioned (example)' })).toHaveCount(1);
  });

  test('it stays on this device after a refresh', async ({ page }) => {
    await openApp(page);
    await makeSyrup(page);
    await expect(page.getByTestId('house-made-cost')).toHaveText('$2.00');
    await page.reload();
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('house-made-item-name').click();
    await expect(page.getByTestId('house-made-cost')).toHaveText('$2.00');
    await expect(page.getByTestId('cocktail-spec')).toContainText('Prep for your staff');
  });
});
