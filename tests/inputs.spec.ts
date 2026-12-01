import { test, expect, type Page } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/** What people actually type and paste: $ signs, commas, decimals key by key, emoji, long and duplicate names. */

const menuLine = (page: Page, name: string) => page.getByTestId('menu-line').filter({ hasText: name });

test.describe('Numbers people type or paste', () => {
  test('"1,234.50" is read; "12,50" is refused with a plain reason instead of becoming $1,250', async ({ page }) => {
    await openApp(page);
    const cost = page.getByLabel('Bottle cost ($)');

    await cost.fill('1,234.50');
    await expect(page.getByTestId('cost-per-oz')).toHaveText('$48.68');

    await cost.fill('12,50');
    await expect(page.getByTestId('bottle-cost-error')).toHaveText(
      'Use a period for cents (12.50), and commas only for thousands (1,250).',
    );
    await expect(page.getByTestId('cost-per-oz')).not.toHaveText('$49.29'); // what $1,250 would have shown
  });

  test('a cocktail typed with "$28.00" and "$13" costs the same in Menu check-up as on the Cocktails tab', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('new-cocktail').click();
    await page.getByTestId('cocktail-name').fill('Pasted prices');
    await page.getByLabel('Ingredient 1 name').fill('Whiskey');
    await page.getByLabel('Ingredient 1 amount').fill('2');
    await page.getByLabel('Ingredient 1 price').fill('$28.00');
    await page.getByLabel('Ingredient 1 purchase size').fill('750');
    await page.getByTestId('cocktail-sell-price-input').fill('$13');
    await expect(page.getByTestId('cocktail-actual-pct')).toHaveText('17.0%');

    await page.getByTestId('tab-menu').click();
    const line = menuLine(page, 'Pasted prices');
    await expect(line.getByTestId('menu-line-cost')).toHaveText('$2.21');
    await expect(line.getByTestId('menu-line-pct')).toHaveText('17.0%');

    // A menu price typed with a $ sign is kept, not erased.
    const price = line.getByTestId('menu-line-price');
    await price.fill('$14');
    await price.press('Enter');
    await expect(menuLine(page, 'Pasted prices').getByTestId('menu-line-price')).toHaveValue('14');
  });
});

test.describe('Names', () => {
  test('emoji names work and names stop at the 120 characters the database keeps', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('new-cocktail').click();
    await page.getByTestId('cocktail-name').fill('A'.repeat(200));
    await expect(page.getByTestId('cocktail-name')).toHaveValue('A'.repeat(120));

    await page.getByTestId('cocktail-name').fill('🍋 Lemon Drop');
    await page.getByTestId('tab-menu').click();
    await expect(page.getByTestId('menu-line-name').filter({ hasText: '🍋 Lemon Drop' })).toHaveCount(1);
  });
});

test.describe('Typing in invoice review and duplicate bottles (signed in)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const list = (): Row[] => [
    { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5 },
  ];

  test('typing 27.75 key by key in invoice review stays 27.75 (it used to become 2775)', async ({ page }) => {
    const rows = list();
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, rows);
    await page.route('**/api/invoices/read', (route) =>
      route.fulfill({
        json: {
          vendor: 'V',
          invoiceDate: '',
          lines: [{ id: 'l1', name: 'Mystery Gin', category: 'spirit', type: 'Gin', format: 'bottle', size_ml: 750, units_per_case: null, cost: null, quantity: 1, note: 'price hard to read', include: false }],
        },
      }),
    );
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-file').setInputFiles({ name: 'i.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });

    const price = page.getByTestId('invoice-line-price');
    await price.pressSequentially('12,50');
    await expect(page.getByTestId('invoice-line-price-problem')).toBeVisible();

    await price.fill('');
    await price.pressSequentially('$27.75');
    await expect(price).toHaveValue('$27.75');
    await expect(page.getByTestId('invoice-line-price-problem')).toHaveCount(0);
    await page.getByTestId('invoice-line-include').check();
    await page.getByTestId('invoice-save').click();

    await expect(page.getByTestId('invoice-summary')).toHaveText('Saved 1 to your price list: 1 new.');
    expect(rows.find((r) => r.name === 'Mystery Gin')?.cost).toBe(27.75);
  });

  test('adding a bottle that is already on the list says so instead of making a second one', async ({ page }) => {
    const rows = list();
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, rows);
    await openApp(page);
    await page.getByTestId('add-bottle-open').click();
    await page.getByTestId('add-name').fill('  buffalo trace ');
    await page.getByTestId('add-cost').fill('27');
    await page.getByTestId('add-save').click();

    await expect(page.getByTestId('add-error')).toHaveText(
      'Buffalo Trace (750 ml) is already on your list. Pick it to update its price instead.',
    );
    expect(rows).toHaveLength(1);
  });
});
