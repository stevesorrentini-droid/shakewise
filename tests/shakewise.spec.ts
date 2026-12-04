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

test.describe('Cocktails: adding bottles', () => {
  test('example bottles can be added to a new cocktail without signing in', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('new-cocktail').click();

    // 1.5 oz of Buffalo Trace at the $28/750 ml example price = $1.66.
    await page.getByTestId('add-bottle-to-cocktail').selectOption({ label: 'Buffalo Trace · $28.00 (example)' });
    await expect(page.getByTestId('ingredient-row')).toHaveCount(1);
    await expect(page.getByLabel('Ingredient 1 name')).toHaveValue('Buffalo Trace');
    await expect(page.getByTestId('cocktail-cost-per-serving')).toHaveText('$1.66');
    await expect(page.getByTestId('example-price-note')).toBeVisible();

    // A second bottle gets its own row: + 1.5 oz Tanqueray ($30/1 L) = $2.99 total.
    await page.getByTestId('add-bottle-to-cocktail').selectOption({ label: 'Tanqueray · $30.00 (example)' });
    await expect(page.getByTestId('ingredient-row')).toHaveCount(2);
    await expect(page.getByTestId('cocktail-cost-per-serving')).toHaveText('$2.99');

    // Typing your real price clears the example warning for that row.
    await page.getByLabel('Ingredient 1 price').fill('26.5');
    await expect(page.getByTestId('example-price-note')).toHaveCount(1);
  });

  test('a typed ingredient row can be swapped to an example bottle', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('new-cocktail').click();
    await page.getByLabel('Ingredient 1 amount').fill('2');
    await page.getByTestId('link-bottle-select').first().selectOption({ label: 'Rittenhouse Rye · $27.00 (example)' });

    await expect(page.getByLabel('Ingredient 1 name')).toHaveValue('Rittenhouse Rye');
    await expect(page.getByLabel('Ingredient 1 amount')).toHaveValue('2');
  });
});


test.describe('Phones', () => {
  test('no tab is wider than the screen on a small phone, a phone or a tablet', async ({ page }) => {
    for (const width of [360, 390, 820]) {
      await page.setViewportSize({ width, height: 844 });
      await openApp(page);
      for (const tab of ['spirits', 'wine', 'sake', 'beer', 'cocktails', 'menu']) {
        await page.getByTestId(`tab-${tab}`).click();
        const tooWide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(tooWide, `${tab} tab at ${width}px overflows by ${tooWide}px`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('all seven tabs fit on an iPhone screen without swiping', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page);
    const [scroll, visible] = await page.getByRole('tablist').evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(scroll).toBeLessThanOrEqual(visible);
    expect(await page.getByTestId('tab-menu').innerText()).toBe('Menu'); // the visible label on phones
  });

  test('every cocktail ingredient field fits on a phone without scrolling sideways', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    const fields = page.getByTestId('ingredient-row').first().locator('input, select');
    for (const field of await fields.all()) {
      const box = await field.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    }
  });
});
