import { test, expect, type Page, type Route } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs } from './helpers';
import type { CocktailRow } from '../src/lib/cocktails';

/**
 * Batches: make a cocktail, press Batch, pick the bottle or container and the water, and every amount
 * is worked out. The starter Old Fashioned: 2 oz Buffalo Trace ($28 / 750 ml), 0.25 oz demerara syrup,
 * 2 dashes of bitters (≈ 68.4 ml a drink), plus an orange peel and a cherry added at service.
 */

async function batchTheExample(page: Page) {
  await openApp(page);
  await page.getByTestId('tab-cocktails').click();
  await page.getByTestId('batch-cocktail').click();
  await expect(page.getByTestId('batch-editor')).toBeVisible();
}

const line = (page: Page, name: string) => page.getByTestId('batch-line').filter({ hasText: name });

test.describe('Batches', () => {
  test('Batch on a cocktail opens its batch: a 1 L bottle, no water, every amount worked out', async ({ page }) => {
    await batchTheExample(page);
    await expect(page.getByTestId('tab-batches')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('batch-name')).toHaveText('Old Fashioned (example)');
    // 1000 / 68.39 ml = 14.6 drinks.
    await expect(page.getByTestId('batch-makes')).toHaveText('Makes 14 drinks (14.6)');
    await expect(line(page, 'Buffalo Trace').getByTestId('batch-line-amount')).toHaveText('865 ml');
    await expect(line(page, 'Buffalo Trace').getByTestId('batch-line-bottles')).toHaveText('· 1.2 × 750 ml');
    await expect(line(page, 'Angostura bitters')).toContainText('2 dash per drink');
    await expect(page.getByTestId('batch-water')).toHaveCount(0);
    await expect(page.getByTestId('batch-at-service')).toContainText('1 Orange peel · 1 Luxardo cherry');
    await expect(page.getByTestId('batch-sheet')).toContainText('No water added: stir or shake each pour over ice as usual.');
  });

  test('20% water: fewer drinks, the water to add, and the pour per drink', async ({ page }) => {
    await batchTheExample(page);
    await page.getByTestId('batch-dilution').filter({ hasText: 'Stirred 20%' }).click();
    // 1000 / (68.39 × 1.2) = 12.2 drinks; 721 ml bourbon, 167 ml water.
    await expect(page.getByTestId('batch-makes')).toHaveText('Makes 12 drinks (12.2)');
    await expect(line(page, 'Buffalo Trace').getByTestId('batch-line-amount')).toHaveText('721 ml');
    await expect(line(page, 'Buffalo Trace').getByTestId('batch-line-bottles')).toHaveText('· 96% of a 750 ml');
    await expect(page.getByTestId('batch-water-amount')).toHaveText('167 ml');
    await expect(page.getByTestId('batch-pour')).toHaveText('2.75 oz (82 ml)');
    await expect(page.getByTestId('batch-total')).toHaveText('1,000 ml · 33.75 oz in all');
    // $28 / 750 ml × 721 ml = $26.91 of bourbon.
    await expect(line(page, 'Buffalo Trace')).toContainText('$26.91');

    // A custom percentage works too.
    await page.getByTestId('batch-dilution-other').fill('25');
    await expect(page.getByTestId('batch-water-amount')).toHaveText('200 ml');
  });

  test('another container, or a number of drinks for an event', async ({ page }) => {
    await batchTheExample(page);
    await page.getByTestId('batch-container').filter({ hasText: '750 ml bottle' }).click();
    // 750 / 68.39 = 10.97: the 11th pour is only a splash short, so it's 11.
    await expect(page.getByTestId('batch-makes')).toHaveText('Makes 11 drinks');
    await page.getByTestId('batch-container-other').click();
    await page.getByTestId('batch-other-amount').fill('2');
    await page.getByTestId('batch-other-unit').selectOption('L');
    await expect(page.getByTestId('batch-makes')).toHaveText('Makes 29 drinks (29.2)');

    await page.getByTestId('batch-target-drinks').click();
    await page.getByTestId('batch-drinks').fill('40');
    // 40 × 2 oz = 80 oz of bourbon: 2.37 L, a little over three 750s.
    await expect(page.getByTestId('batch-makes')).toHaveText('Makes 40 drinks');
    await expect(line(page, 'Buffalo Trace').getByTestId('batch-line-amount')).toHaveText('2.37 L');
    await expect(line(page, 'Buffalo Trace').getByTestId('batch-line-bottles')).toHaveText('· 3.2 × 750 ml');
  });

  test('untick an ingredient to add it at service instead', async ({ page }) => {
    await batchTheExample(page);
    await page.getByTestId('batch-include').nth(2).uncheck(); // the bitters
    await expect(page.getByTestId('batch-line')).toHaveCount(2);
    await expect(page.getByTestId('batch-at-service')).toContainText('2 dash Angostura bitters');
  });

  test('saved with the cocktail: the batch is still there after a reload, in the Batches list', async ({ page }) => {
    await batchTheExample(page);
    await page.getByTestId('batch-dilution').filter({ hasText: 'Stirred 20%' }).click();
    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
    await page.getByTestId('tab-batches').click();
    await expect(page.getByTestId('batch-item')).toHaveText(['Old Fashioned (example)1 L bottle · 20% water']);
    await expect(page.getByTestId('batch-makes')).toHaveText('Makes 12 drinks (12.2)');

    // Batch on the same cocktail again opens the same batch, rather than another.
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('batch-cocktail').click();
    await expect(page.getByTestId('batch-item')).toHaveCount(1);
  });

  test('the Batches tab on its own: pick a cocktail to batch, and delete a batch', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-batches').click();
    await expect(page.getByTestId('batches-empty')).toContainText('Batch a cocktail');
    await page.getByTestId('batch-new').selectOption({ label: 'Old Fashioned (example)' });
    await expect(page.getByTestId('batch-makes')).toHaveText('Makes 14 drinks (14.6)');
    await page.getByTestId('batch-delete').click();
    await expect(page.getByTestId('batches-empty')).toBeVisible();
  });

  test('signed out, the batch sheet asks to sign in first (it is part of Pro)', async ({ page }) => {
    test.skip(!ref, 'Supabase is not configured in .env.local');
    await batchTheExample(page);
    await page.getByTestId('batch-sheet-one').click();
    await expect(page.getByTestId('batch-sheet-sign-in-form')).toContainText('Sign in to download batch sheets.');
    await expect(page.getByTestId('batch-sheet-sign-in-email')).toBeFocused();
  });

  test.describe('signed in', () => {
    test.skip(!ref, 'Supabase is not configured in .env.local');

    test('the batch is saved to the account with the cocktail, and follows the price list', async ({ page }) => {
      await signInAs(page, 'owner@testbar.com');
      await mockPriceItems(page, [{ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 30 }]);
      const rows: CocktailRow[] = [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'House Manhattan',
          ingredients: [
            { id: 'r1', name: 'Buffalo Trace', quantity: '2', unit: 'oz', price: '30', size: '750', buyUnit: 'ml', priceItemId: 'bt' },
            { id: 'r2', name: 'Sweet vermouth', quantity: '1', unit: 'oz', price: '20', size: '1000', buyUnit: 'ml' },
          ],
          sell_price: 15,
          target_pct: 20,
          batch_plans: null,
        },
      ];
      const saves: CocktailRow[] = [];
      await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, async (route: Route) => {
        const req = route.request();
        if (req.method() === 'GET') return route.fulfill({ json: rows });
        if (req.method() === 'POST') {
          for (const r of req.postDataJSON() as CocktailRow[]) {
            saves.push(r);
            rows[rows.findIndex((x) => x.id === r.id)] = r;
          }
          return route.fulfill({ status: 201, json: [] });
        }
        return route.fulfill({ status: 204 });
      });
      await openApp(page);
      await page.getByTestId('tab-cocktails').click();
      await page.getByTestId('batch-cocktail').click();
      // Sent before the Batches tab loads the list, so it's there when it does.
      await expect.poll(() => saves.some((s) => (s.batch_plans?.length ?? 0) === 1)).toBe(true);
      await page.getByTestId('batch-container').filter({ hasText: '1.75 L bottle' }).click();
      await expect.poll(() => saves.at(-1)?.batch_plans?.[0]?.containerMl).toBe(1750);
      // The ingredients went back unchanged.
      expect(saves.at(-1)?.ingredients).toEqual(rows[0].ingredients);

      // 3 oz a drink: 1750 / 88.72 = 19.7 drinks; 1,167 ml of bourbon at $30 / 750 ml = $46.67.
      await expect(page.getByTestId('batch-makes')).toHaveText('Makes 19 drinks (19.7)');
      await expect(line(page, 'Buffalo Trace')).toContainText('$46.67');
    });

    test('signed in, the batch sheet downloads as a PDF named after the cocktail', async ({ page }) => {
      await signInAs(page, 'owner@testbar.com');
      await mockPriceItems(page, []);
      const rows: CocktailRow[] = [
        {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'House Negroni',
          ingredients: [
            { id: 'g', name: 'Gin', quantity: '1', unit: 'oz', price: '30', size: '750', buyUnit: 'ml' },
            { id: 'c', name: 'Campari', quantity: '1', unit: 'oz', price: '36', size: '1000', buyUnit: 'ml' },
            { id: 'v', name: 'Sweet vermouth', quantity: '1', unit: 'oz', price: '34', size: '1000', buyUnit: 'ml' },
          ],
          sell_price: 14,
          target_pct: 22,
          batch_plans: [
            { id: 'p1', target: 'container', containerMl: 750, drinks: 20, dilutionPct: 0, leaveOut: [] },
            { id: 'p2', target: 'drinks', containerMl: 1000, drinks: 40, dilutionPct: 20, leaveOut: [] },
          ],
        },
      ];
      await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (route: Route) =>
        route.request().method() === 'GET' ? route.fulfill({ json: rows }) : route.fulfill({ status: 201, json: [] }),
      );
      await openApp(page);
      await page.getByTestId('tab-batches').click();
      await expect(page.getByTestId('batch-item')).toHaveCount(2);
      const [one] = await Promise.all([page.waitForEvent('download'), page.getByTestId('batch-sheet-one').click()]);
      expect(one.suggestedFilename()).toBe('house-negroni-batch.pdf');
      const [all] = await Promise.all([page.waitForEvent('download'), page.getByTestId('batch-sheet-all').click()]);
      expect(all.suggestedFilename()).toBe('shakewise-batch-sheets.pdf');
    });
  });
});
