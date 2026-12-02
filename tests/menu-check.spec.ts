import { test, expect, type Page } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/** Menu check-up: every drink's cost %, worst first, with the price that fixes it. */

async function openMenuCheck(page: Page) {
  await openApp(page);
  await page.getByTestId('tab-menu').click();
  await expect(page.getByTestId('menu-check')).toBeVisible();
}

const line = (page: Page, name: string) => page.getByTestId('menu-line').filter({ hasText: name });

test.describe('Menu check-up (no account)', () => {
  test('the example Old Fashioned is flagged, and one tap fixes its price', async ({ page }) => {
    await openMenuCheck(page);
    const oldFashioned = line(page, 'Old Fashioned (example)');

    // $2.84 at $14 = 20.3%, just over the 20% target; $14.25 fixes it.
    await expect(oldFashioned.getByTestId('menu-line-status')).toHaveText('Over target');
    await expect(oldFashioned.getByTestId('menu-line-pct')).toHaveText('20.3%');
    await expect(page.getByTestId('menu-over-count')).toHaveText('1 of 1');
    await expect(page.getByTestId('menu-gain')).toHaveText('+$0.25');
    await expect(page.getByTestId('menu-add-bottles-note')).toBeVisible();

    await oldFashioned.getByTestId('menu-line-use-suggested').click();

    await expect(oldFashioned.getByTestId('menu-line-status')).toHaveText('On target');
    await expect(oldFashioned.getByTestId('menu-line-price')).toHaveValue('14.25');
    await expect(page.getByTestId('menu-over-count')).toHaveText('0 of 1');

    // The new price is the cocktail's sell price, so it's still there after a reload.
    await page.reload();
    await page.getByTestId('tab-menu').click();
    await expect(line(page, 'Old Fashioned (example)').getByTestId('menu-line-price')).toHaveValue('14.25');
  });

  test('typing a menu price rechecks the drink', async ({ page }) => {
    await openMenuCheck(page);
    const price = line(page, 'Old Fashioned (example)').getByTestId('menu-line-price');
    await price.fill('12');
    await price.press('Enter');

    // $2.838 at $12 = 23.65%, shown as 23.7%
    await expect(line(page, 'Old Fashioned (example)').getByTestId('menu-line-pct')).toHaveText('23.7%');
    await expect(line(page, 'Old Fashioned (example)').getByTestId('menu-line-gain')).toHaveText('+$2.25 per sale at $14.25');
  });
});

test.describe('Menu check-up (signed in)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  async function setup(page: Page, rows: Row[]) {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, rows);
    // An empty cocktails table in the account: the check-up shows the example Old Fashioned.
    await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );
    await openMenuCheck(page);
  }

  const menu = (): Row[] => [
    { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', size_ml: 750, cost: 26.5, menu_price: 9 },
    { id: 'red', name: 'House Red', category: 'wine', type: 'Red', size_ml: 750, cost: 40, menu_price: 12 },
    {
      id: 'lager',
      name: 'Lager',
      category: 'beer',
      type: 'Lager',
      size_ml: 355,
      cost: 30,
      format: 'case',
      units_per_case: 24,
      menu_price: null,
    },
  ];

  test('saved bottles join the check-up, worst cost % first', async ({ page }) => {
    await setup(page, menu());

    await expect(page.getByTestId('menu-line-name')).toHaveText([
      'House Red', // 65.7%
      'Old Fashioned (example)', // 20.3%
      'Buffalo Trace', // 17.4%
      'Lager', // no menu price yet
    ]);
    await expect(line(page, 'House Red').getByTestId('menu-line-pct')).toHaveText('65.7%');
    await expect(line(page, 'Lager').getByTestId('menu-line-status')).toHaveText('Needs a menu price');
    await expect(page.getByTestId('menu-over-count')).toHaveText('2 of 3');
    await expect(page.getByTestId('menu-add-bottles-note')).toHaveCount(0);
  });

  test('menu prices and pour sizes save to the price list', async ({ page }) => {
    const rows = menu();
    await setup(page, rows);

    // Lager: $30 for 24 cans = $1.25 a can; at $5 that's exactly 25%, on target.
    const lagerPrice = line(page, 'Lager').getByTestId('menu-line-price');
    await lagerPrice.fill('5');
    await lagerPrice.press('Enter');
    await expect(line(page, 'Lager').getByTestId('menu-line-status')).toHaveText('On target');
    await expect(page.getByTestId('menu-filter-no_price')).toHaveText('Needs a menu price · 0');
    expect(rows.find((r) => r.id === 'lager')?.menu_price).toBe(5);

    // House Red: use the suggested $26.50 for a 5 oz glass.
    await line(page, 'House Red').getByTestId('menu-line-use-suggested').click();
    await expect(line(page, 'House Red').getByTestId('menu-line-status')).toHaveText('On target');
    expect(rows.find((r) => r.id === 'red')?.menu_price).toBe(26.5);

    // A 6 oz pour costs $9.46 and pushes it back over 30%.
    const pour = line(page, 'House Red').getByTestId('menu-line-pour');
    await pour.fill('6');
    await pour.press('Enter');
    await expect(line(page, 'House Red').getByTestId('menu-line-cost')).toHaveText('$9.46');
    await expect(line(page, 'House Red').getByTestId('menu-line-status')).toHaveText('Over target');
    expect(rows.find((r) => r.id === 'red')?.pour_oz).toBe(6);
  });

  test('"Over target" shows only the drinks that need a new price', async ({ page }) => {
    await setup(page, menu());
    await page.getByTestId('menu-filter-over').click();
    await expect(page.getByTestId('menu-line-name')).toHaveText(['House Red', 'Old Fashioned (example)']);
  });

  test('a price that cannot be saved says why, in plain words', async ({ page }) => {
    await setup(page, menu());
    await page.route(`https://${ref}.supabase.co/rest/v1/price_items**`, (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 400, json: { code: '42703', message: 'column price_items.menu_price does not exist' } })
        : route.fallback(),
    );
    const price = line(page, 'Lager').getByTestId('menu-line-price');
    await price.fill('5');
    await price.press('Enter');

    await expect(line(page, 'Lager').getByTestId('menu-line-error')).toHaveText(
      'Shakewise is being updated. Your saved prices are safe. Try again in a few minutes.',
    );
  });
});

test.describe('Menu check-up: the exact-target boundary', () => {
  test('a cocktail at exactly its target cost % shows On target and no fix button', async ({ page }) => {
    // Seed one cocktail on this device: $1.30 + $1.10 + $0.20 = $2.60 at $13 = exactly 20%
    // (in JavaScript the sum is 2.6000000000000005, a float hair over).
    await page.addInitScript(() => {
      const ing = (id: string, name: string, price: string) => ({ id, name, quantity: '1', unit: 'each', price, size: '1', buyUnit: 'each' });
      localStorage.setItem(
        'shakewise.cocktails.v1',
        JSON.stringify([{ id: 'edge', name: 'Exactly 20%', sellPrice: '13', targetPct: '20', rows: [ing('a', 'A', '1.3'), ing('b', 'B', '1.1'), ing('c', 'C', '0.2')] }]),
      );
    });
    await openMenuCheck(page);
    const edge = line(page, 'Exactly 20%');

    await expect(edge.getByTestId('menu-line-pct')).toHaveText('20.00%');
    await expect(edge.getByTestId('menu-line-status')).toHaveText('On target');
    await expect(edge.getByTestId('menu-line-use-suggested')).toHaveCount(0);
    await expect(page.getByTestId('menu-over-count')).toHaveText('0 of 1');
  });

  test('a cocktail just over target shows two decimals, so it never reads as "20.0%"', async ({ page }) => {
    // $2.61 at $13 = 20.08%: over target, but one decimal would show "20.1%" or, at 20.04%, "20.0%".
    await page.addInitScript(() => {
      localStorage.setItem(
        'shakewise.cocktails.v1',
        JSON.stringify([{ id: 'near', name: 'Just over', sellPrice: '13', targetPct: '20', rows: [{ id: 'a', name: 'A', quantity: '1', unit: 'each', price: '2.61', size: '1', buyUnit: 'each' }] }]),
      );
    });
    await openMenuCheck(page);
    const near = line(page, 'Just over');
    await expect(near.getByTestId('menu-line-pct')).toHaveText('20.08%');
    await expect(near.getByTestId('menu-line-status')).toHaveText('Over target');
  });
});

test.describe('Target cost % edges', () => {
  test('a cocktail with a 150% target is checked against the 20% default, and the screen says so', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'shakewise.cocktails.v1',
        JSON.stringify([{ id: 'bad', name: 'Bad target', sellPrice: '13', targetPct: '150', rows: [{ id: 'a', name: 'A', quantity: '1', unit: 'each', price: '2', size: '1', buyUnit: 'each' }] }]),
      );
    });
    await openMenuCheck(page);
    const bad = line(page, 'Bad target');
    await expect(bad.getByTestId('menu-line-target')).toHaveText('Cost % (target 20%, default)');
    await expect(bad.getByTestId('menu-line-target-note')).toContainText('Fix it on the Cocktails tab.');
  });

  test('the calculator refuses a 0.5% target instead of suggesting a $331 pour', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('target-pct-input').first().fill('0.5');
    await expect(page.getByText('Target must be between 1% and 99%.')).toBeVisible();
    await page.getByTestId('target-pct-input').first().fill('1');
    await expect(page.getByText('Target must be between 1% and 99%.')).toHaveCount(0);
  });
});

