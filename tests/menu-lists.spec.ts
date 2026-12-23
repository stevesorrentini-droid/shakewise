import { test, expect, type Page } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/**
 * Menu check-up split into lists: the full menu, signature cocktails, the wine list, the beer list
 * and N/A. Each list has its own numbers; a cocktail picks its menu, a bottle can be marked N/A.
 */

const line = (page: Page, name: string) => page.getByTestId('menu-line').filter({ hasText: name });
const names = (page: Page) => page.getByTestId('menu-line-name').allTextContents();

async function openMenuCheck(page: Page) {
  await openApp(page);
  await page.getByTestId('tab-menu').click();
  await expect(page.getByTestId('menu-check')).toBeVisible();
}

test.describe('Menu lists (no account)', () => {
  test('a cocktail starts on the signature list and can be moved to N/A', async ({ page }) => {
    await openMenuCheck(page);
    await expect(page.getByTestId('menu-list-full')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('menu-list-signature')).toContainText('1');
    await expect(page.getByTestId('menu-list-na')).toContainText('0');

    await page.getByTestId('menu-list-na').click();
    await expect(page.getByTestId('menu-empty')).toContainText('Nothing on the N/A list yet');

    await page.getByTestId('menu-list-full').click();
    await line(page, 'Old Fashioned').getByTestId('menu-line-section').selectOption('na');
    await expect(page.getByTestId('menu-list-na')).toContainText('1');
    await expect(page.getByTestId('menu-list-signature')).toContainText('0');

    // Kept with the cocktail.
    await page.reload();
    await page.getByTestId('tab-menu').click();
    await page.getByTestId('menu-list-na').click();
    expect(await names(page)).toEqual(['Old Fashioned (example)']);
    await expect(line(page, 'Old Fashioned').getByTestId('menu-line-section')).toHaveValue('na');
  });
});

test.describe('Menu lists (signed in)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const bar = (): Row[] => [
    { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', size_ml: 750, cost: 26.5, menu_price: 9 },
    // $40 a bottle, 5 oz glass: $7.89 at $12 = 65.7%, well over the wine target.
    { id: 'red', name: 'House Red', category: 'wine', type: 'Red', size_ml: 750, cost: 40, menu_price: 12 },
    { id: 'dassai', name: 'Dassai 45', category: 'sake', type: 'Junmai Daiginjo', size_ml: 720, cost: 30, menu_price: 14 },
    { id: 'lager', name: 'Lager', category: 'beer', type: 'Lager', size_ml: 355, cost: 30, format: 'case', units_per_case: 24, menu_price: 6 },
    { id: 'athletic', name: 'Athletic Run Wild', category: 'beer', type: 'N/A IPA', size_ml: 355, cost: 36, format: 'case', units_per_case: 24, menu_price: 7 },
  ];

  async function setup(page: Page, rows: Row[]) {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, rows);
    await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );
    await openMenuCheck(page);
  }

  test('each list shows its own drinks and its own numbers', async ({ page }) => {
    await setup(page, bar());
    await expect(page.getByTestId('menu-list-full')).toContainText('6');
    await expect(page.getByTestId('menu-list-wine')).toContainText('2');
    await expect(page.getByTestId('menu-list-beer')).toContainText('2');

    await page.getByTestId('menu-list-wine').click();
    // Sake goes with the wine.
    expect((await names(page)).sort()).toEqual(['Dassai 45', 'House Red']);
    await expect(page.getByTestId('menu-over-count')).toHaveText('1 of 2');
    await expect(page.getByTestId('menu-filter-all')).toHaveText('All · 2');

    await page.getByTestId('menu-list-beer').click();
    expect((await names(page)).sort()).toEqual(['Athletic Run Wild', 'Lager']);

    // Spirits by the pour are on the full menu only.
    await page.getByTestId('menu-list-full').click();
    await expect(line(page, 'Buffalo Trace')).toBeVisible();
    await expect(line(page, 'Buffalo Trace').getByTestId('menu-line-section')).toHaveCount(0);
  });

  test('an N/A beer is ticked onto the N/A list, and it stays with the bottle', async ({ page }) => {
    const rows = bar();
    await setup(page, rows);
    await page.getByTestId('menu-list-beer').click();
    await line(page, 'Athletic Run Wild').getByTestId('menu-line-na').click();

    await expect(page.getByTestId('menu-list-beer')).toContainText('1');
    await expect(page.getByTestId('menu-list-na')).toContainText('1');
    expect(await names(page)).toEqual(['Lager']);
    await expect.poll(() => rows.find((r) => r.id === 'athletic')?.non_alcoholic).toBe(true);

    await page.getByTestId('menu-list-na').click();
    expect(await names(page)).toEqual(['Athletic Run Wild']);
    await expect(line(page, 'Athletic Run Wild').getByTestId('menu-line-na')).toBeChecked();
  });

  test('a cocktail moved to the full menu only leaves the signature list, and is saved that way', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    const saves: Record<string, unknown>[] = [];
    const daiquiri = {
      id: 'daq',
      name: 'Daiquiri',
      ingredients: [{ id: 'r1', name: 'Rum', quantity: '2', unit: 'oz', price: '20', size: '750', buyUnit: 'ml' }],
      sell_price: 12,
      target_pct: 20,
      spec: null,
      batch: null,
      batch_plans: null,
      menu_section: null,
    };
    await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: [daiquiri] });
      const body = route.request().postDataJSON();
      saves.push(...(Array.isArray(body) ? body : [body]));
      return route.fulfill({ status: 201, json: [] });
    });
    await openMenuCheck(page);
    await page.getByTestId('menu-list-signature').click();
    expect(await names(page)).toEqual(['Daiquiri']);

    await line(page, 'Daiquiri').getByTestId('menu-line-section').selectOption('classic');
    await expect(page.getByTestId('menu-empty')).toContainText('No signature cocktails yet');
    await expect.poll(() => saves.at(-1)?.menu_section).toBe('classic');
    await page.getByTestId('menu-list-full').click();
    await expect(line(page, 'Daiquiri').getByTestId('menu-line-section')).toHaveValue('classic');
  });

  test('a list downloads on its own; the full menu downloads list by list', async ({ page }) => {
    await setup(page, bar());
    await page.getByTestId('menu-list-wine').click();
    const [one] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-menu').getByTestId('export-xlsx').click()]);
    expect(one.suggestedFilename()).toMatch(/^shakewise-menu-wine-\d{4}-\d{2}-\d{2}\.xlsx$/);

    await page.getByTestId('menu-list-full').click();
    const [all] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-menu').getByTestId('export-pdf').click()]);
    expect(all.suggestedFilename()).toMatch(/^shakewise-menu-\d{4}-\d{2}-\d{2}\.pdf$/);
  });
});
