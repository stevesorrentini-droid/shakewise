import { openApp, waitForApp } from './helpers';
import { test, expect } from '@playwright/test';

// The free calculator lives on the home page. Playwright starts the app
// for us (see webServer in playwright.config.ts).
const APP = '/';

test.beforeEach(async ({ page }) => {
  await openApp(page, APP);
});

test.describe('Spirits: pour calculator', () => {
  test('shows the right pour cost for Buffalo Trace', async ({ page }) => {
    // $28 for 750 ml = $1.10 per oz, so a 1.5 oz pour = $1.66
    await expect(page.getByTestId('calc-spirit-name')).toHaveText('Buffalo Trace');
    await expect(page.getByTestId('cost-per-oz')).toHaveText('$1.10');
    await expect(page.getByTestId('pour-cost')).toHaveText('$1.66');
    await expect(page.getByTestId('pours-per-bottle')).toHaveText('16');
  });

  test('cost % and status update when the sell price changes', async ({ page }) => {
    await page.getByTestId('sell-price-input').fill('12');
    await expect(page.getByTestId('actual-pct')).toHaveText('13.8%');
    await expect(page.getByTestId('target-status')).toHaveText('On target');

    await page.getByTestId('sell-price-input').fill('6');
    await expect(page.getByTestId('actual-pct')).toHaveText('27.6%');
    await expect(page.getByTestId('target-status')).toHaveText('Over target');
  });

  test('suggested price rounds up to the next 25 cents', async ({ page }) => {
    // $1.66 / 20% = $8.28, rounded up to $8.50
    await expect(page.getByTestId('suggested-price')).toHaveText('$8.50');
    await page.getByTestId('use-suggested-price').click();
    await expect(page.getByTestId('sell-price-input')).toHaveValue('8.50');
  });

  test('rejects a negative bottle cost', async ({ page }) => {
    await page.getByTestId('bottle-cost-input').fill('-5');
    await expect(page.getByTestId('bottle-cost-error')).toHaveText("Bottle cost can't be negative.");
  });

  test('search filters the spirit list', async ({ page }) => {
    await page.getByTestId('spirit-search').fill('tequila');
    await expect(page.getByTestId('spirit-item')).toHaveCount(5);
  });
});

test.describe('Cocktails', () => {
  test('Old Fashioned example costs $2.84 and is over target', async ({ page }) => {
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-cost-per-serving')).toHaveText('$2.84');
    await expect(page.getByTestId('cocktail-actual-pct')).toHaveText('20.3%');
    await expect(page.getByTestId('cocktail-target-status')).toHaveText('Over target');
    await expect(page.getByTestId('cocktail-suggested-price')).toHaveText('$14.25');
  });

  test('a new cocktail is saved after reloading the page', async ({ page }) => {
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('new-cocktail').click();
    await page.getByTestId('cocktail-name').fill('Test Martini');
    await page.reload();
    await waitForApp(page);
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-item-name').filter({ hasText: 'Test Martini' })).toBeVisible();
  });
});
