import { test, expect } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs } from './helpers';

// Search everything, at the top: pick a bottle, cocktail or tool and it opens where it lives.

const BAR = [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, par: 3 },
  { id: 'mod', name: 'Modelo Especial', category: 'beer', type: 'Lager', format: 'keg', size_ml: 58673.84, cost: 189 },
];
const NEGRONI = {
  id: '11111111-0000-4000-8000-000000000001',
  name: 'House Negroni',
  ingredients: [],
  sell_price: 14,
  target_pct: 20,
  spec: null,
  batch: null,
  batch_plans: null,
  menu_section: null,
};

test.describe('Search', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test.beforeEach(async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, BAR);
    await mockInventory(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (r) => r.fulfill({ json: r.request().method() === 'GET' ? [NEGRONI] : [] }));
    await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
    await openApp(page);
  });

  test('a bottle opens on its own tab, selected', async ({ page }) => {
    await page.getByTestId('search-input').fill('buffalo');
    await expect(page.getByTestId('search-hit').first()).toHaveAttribute('data-kind', 'bottle');
    await page.getByTestId('search-input').press('Enter');
    await expect(page.getByTestId('calc-spirit-name')).toHaveText('Buffalo Trace');
    await expect(page.getByTestId('search-results')).toHaveCount(0);
  });

  test('a cocktail opens on Cocktails, even from Inventory', async ({ page }) => {
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('search-input').fill('negroni');
    await page.getByTestId('search-hit').filter({ hasText: 'House Negroni' }).click();
    await expect(page.getByTestId('view-costing')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('cocktail-name')).toHaveValue('House Negroni');
  });

  test('a tool by what it is for; nothing found says so', async ({ page }) => {
    await page.getByTestId('search-input').fill('invoice');
    await page.getByTestId('search-input').press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('search-input').fill('zzz');
    await expect(page.getByTestId('search-empty')).toContainText('Nothing called');
  });
});
