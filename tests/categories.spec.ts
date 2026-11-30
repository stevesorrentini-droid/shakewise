import { openApp } from './helpers';
import { test, expect } from '@playwright/test';

// From tester feedback (Nov 30, 2026): spirits, wine and sake each get their own
// tab, and bottles are grouped by type inside each one.

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test('spirits open first, grouped by type, with no wine or sake mixed in', async ({ page }) => {
  const groups = page.getByTestId('type-group-name');
  await expect(groups).toContainText(['Bourbon', 'Rye', 'Scotch', 'Tequila', 'Mezcal', 'Vodka', 'Gin', 'Rum']);
  await expect(page.getByTestId('spirit-item').filter({ hasText: 'House Cabernet' })).toHaveCount(0);
});

test('a type button shows only that type', async ({ page }) => {
  await page.getByTestId('type-filter').filter({ hasText: 'Tequila' }).click();
  await expect(page.getByTestId('type-group-name')).toHaveText(['Tequila']);
  await expect(page.getByTestId('spirit-item')).toHaveCount(5);

  await page.getByTestId('type-filter-all').click();
  await expect(page.getByTestId('type-group-name')).toHaveCount(8);
});

test('wine has its own tab, grouped by style, priced by the 5 oz glass', async ({ page }) => {
  await page.getByTestId('tab-wine').click();
  await expect(page.getByTestId('type-group-name')).toHaveText(['Red', 'White', 'Rosé', 'Sparkling']);
  await expect(page.getByTestId('calc-spirit-name')).toHaveText('House Cabernet');
  // $12 for 750 ml = $0.47 per oz, so a 5 oz glass = $2.37
  await expect(page.getByTestId('pour-cost')).toHaveText('$2.37');
});

test('sake has its own tab, grouped by grade', async ({ page }) => {
  await page.getByTestId('tab-sake').click();
  await expect(page.getByTestId('type-group-name')).toHaveText(['Junmai', 'Ginjo', 'Daiginjo', 'Nigori']);
  await expect(page.getByTestId('pour-oz-input')).toHaveValue('3');
});
