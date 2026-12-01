import { openApp, waitForApp } from './helpers';
import { test, expect, type Page, type Route } from '@playwright/test';
import fs from 'fs';
import path from 'path';

/**
 * Signed-in price list, tested without a real inbox or database:
 * a fake session goes into the browser, and Supabase's API is answered by mocks.
 */

function supabaseRef(): string | null {
  const fromEnv = process.env.NEXT_PUBLIC_SUPABASE_URL;
  let url = fromEnv;
  if (!url) {
    const envFile = path.resolve(__dirname, '../.env.local');
    if (fs.existsSync(envFile)) {
      url = fs.readFileSync(envFile, 'utf8').match(/^NEXT_PUBLIC_SUPABASE_URL=(.+)$/m)?.[1]?.trim();
    }
  }
  return url?.match(/^https:\/\/([^.]+)\.supabase\.co/)?.[1] ?? null;
}

const ref = supabaseRef();

type Row = { id: string; name: string; category: string; type: string; size_ml: number; cost: number };

async function signInAs(page: Page, email: string) {
  const session = {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: '00000000-0000-0000-0000-000000000001',
      aud: 'authenticated',
      role: 'authenticated',
      email,
      app_metadata: { provider: 'email' },
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  };
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [`sb-${ref}-auth-token`, JSON.stringify(session)],
  );
}

/** A tiny fake of the price_items table behind Supabase's REST API. */
async function mockPriceItems(page: Page, rows: Row[]) {
  let next = 100;
  await page.route(`https://${ref}.supabase.co/rest/v1/price_items**`, async (route: Route) => {
    const req = route.request();
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const reply = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');

    if (req.method() === 'GET') return reply(rows);
    if (req.method() === 'POST') {
      const row = { id: `row-${next++}`, ...req.postDataJSON() } as Row;
      rows.push(row);
      return reply(single ? row : [row]);
    }
    if (req.method() === 'PATCH') {
      const row = rows.find((r) => r.id === id)!;
      Object.assign(row, req.postDataJSON());
      return reply(single ? row : [row]);
    }
    if (req.method() === 'DELETE') {
      rows.splice(rows.findIndex((r) => r.id === id), 1);
      return route.fulfill({ status: 204 });
    }
    return route.continue();
  });
}

test.describe('Price list (signed in)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('saved bottles show first, grouped by type, at your price', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, [
      { id: 'row-1', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', size_ml: 750, cost: 26.5 },
    ]);
    await openApp(page);

    await expect(page.getByTestId('account-signed-in')).toContainText('manager@testbar.com');
    await expect(page.getByTestId('my-type-group-name')).toHaveText(['Bourbon']);
    await page.getByTestId('my-bottle-item').filter({ hasText: 'Buffalo Trace' }).click();
    // $26.50 for 750 ml = $1.04 per oz
    await expect(page.getByTestId('cost-per-oz')).toHaveText('$1.04');
    await expect(page.getByTestId('save-bottle-button')).toHaveText('Update price');
  });

  test('an example saved with your invoice price joins your list', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    await openApp(page);

    await page.getByTestId('spirit-item').filter({ hasText: "Tito's" }).click();
    await page.getByTestId('bottle-cost-input').fill('21.99');
    await page.getByTestId('save-bottle-button').click();

    await expect(page.getByTestId('save-bottle-message')).toHaveText('Saved to your price list.');
    await expect(page.getByTestId('my-bottle-item').filter({ hasText: "Tito's" })).toContainText('your price $21.99');
  });

  test('a saved bottle can be removed', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, [
      { id: 'row-1', name: 'House Pinot', category: 'wine', type: 'Red', size_ml: 750, cost: 14 },
    ]);
    await openApp(page);
    await page.getByTestId('tab-wine').click();

    await page.getByTestId('my-bottle-item').filter({ hasText: 'House Pinot' }).click();
    await page.getByTestId('delete-bottle-button').click();
    await expect(page.getByTestId('my-bottle-item')).toHaveCount(0);
  });
});

test.describe('Sign in (signed out)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a bad email is caught before anything is sent', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('sign-in-open').click();
    await page.getByTestId('sign-in-email').fill('not-an-email');
    await page.getByTestId('sign-in-submit').click();
    await expect(page.getByTestId('sign-in-message')).toHaveText('Enter a valid email address.');
  });

  test('a good email asks for a link and says to check the inbox', async ({ page }) => {
    await page.route(`https://${ref}.supabase.co/auth/v1/otp**`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
    );
    await openApp(page);
    await page.getByTestId('sign-in-open').click();
    await page.getByTestId('sign-in-email').fill('owner@testbar.com');
    await page.getByTestId('sign-in-submit').click();
    await expect(page.getByTestId('sign-in-message')).toHaveText('Check owner@testbar.com for your sign-in link.');
  });
});

test.describe('Cocktails use your price list', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('linking an ingredient pulls your bottle price into the spec', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, [
      { id: 'row-1', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', size_ml: 750, cost: 26.5 },
    ]);
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();

    // The example Old Fashioned costs $2.84 with the $28 example bottle.
    await expect(page.getByTestId('cocktail-cost-per-serving')).toHaveText('$2.84');

    // Link the bourbon to the saved $26.50 bottle: 2 oz now costs $2.09, so the drink is $2.72.
    await page.getByTestId('link-bottle-select').first().selectOption({ label: 'Buffalo Trace · $26.50' });
    await expect(page.getByTestId('linked-bottle')).toBeVisible();
    await expect(page.getByTestId('cocktail-cost-per-serving')).toHaveText('$2.72');
  });

  test('typing a price by hand unlinks the ingredient', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, [
      { id: 'row-1', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', size_ml: 750, cost: 26.5 },
    ]);
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('link-bottle-select').first().selectOption({ label: 'Buffalo Trace · $26.50' });

    await page.getByLabel('Ingredient 1 price').fill('30');
    await expect(page.getByTestId('linked-bottle')).toHaveCount(0);
  });
});

type CocktailRow = { id: string; name: string; ingredients: unknown[]; sell_price: number | null; target_pct: number | null };

/** A tiny fake of the cocktails table. `saves` records every upsert so tests can check what was sent. */
async function mockCocktails(page: Page, rows: CocktailRow[]) {
  const saves: CocktailRow[][] = [];
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as CocktailRow[];
      saves.push(body);
      for (const r of body) {
        const i = rows.findIndex((x) => x.id === r.id);
        if (i >= 0) rows[i] = r;
        else rows.push(r);
      }
      return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
    }
    if (req.method() === 'DELETE') {
      const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');
      rows.splice(rows.findIndex((r) => r.id === id), 1);
      return route.fulfill({ status: 204 });
    }
    return route.continue();
  });
  return saves;
}

const negroni: CocktailRow = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'House Negroni',
  ingredients: [
    { id: 'a', name: 'Gin', quantity: '1', unit: 'oz', price: '30', size: '1', buyUnit: 'L' },
    { id: 'b', name: 'Campari', quantity: '1', unit: 'oz', price: '28', size: '750', buyUnit: 'ml' },
    { id: 'c', name: 'Sweet vermouth', quantity: '1', unit: 'oz', price: '18', size: '1', buyUnit: 'L' },
  ],
  sell_price: 13,
  target_pct: 20,
};

test.describe('Cocktails sync to your account', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('your account cocktails load on any device', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    await mockCocktails(page, [structuredClone(negroni)]);
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();

    await expect(page.getByTestId('cocktail-item-name')).toHaveText(['House Negroni']);
    await expect(page.getByTestId('cocktail-sync-status')).toHaveText('Saved to your account.');
    // Gin $0.89 + Campari $1.10 + vermouth $0.53 = $2.52
    await expect(page.getByTestId('cocktail-cost-per-serving')).toHaveText('$2.52');
  });

  test('edits are saved to the account shortly after you stop typing', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    const saves = await mockCocktails(page, [structuredClone(negroni)]);
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();

    await page.getByTestId('cocktail-name').fill('Negroni Sbagliato');
    await expect(page.getByTestId('cocktail-sync-status')).toHaveText('Saved to your account.');
    // Typing many letters sends one save, not one per keystroke.
    expect(saves).toHaveLength(1);
    expect(saves[0][0].name).toBe('Negroni Sbagliato');
  });

  test('first sign-in moves this device\'s cocktails into an empty account', async ({ page }) => {
    await signInAs(page, 'new.manager@testbar.com');
    await mockPriceItems(page, []);
    const rows: CocktailRow[] = [];
    await mockCocktails(page, rows);
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();

    await expect(page.getByTestId('cocktail-item-name')).toHaveText(['Old Fashioned (example)']);
    // Exactly one copy in the account, even if the page loads twice (regression test for duplicates).
    await expect.poll(() => rows.map((r) => r.name)).toEqual(['Old Fashioned (example)']);
    await page.reload();
    await waitForApp(page);
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-item-name')).toHaveText(['Old Fashioned (example)']);
    expect(rows).toHaveLength(1);
  });

  test('a new cocktail and a delete both reach the account', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    const rows = [structuredClone(negroni)];
    await mockCocktails(page, rows);
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();

    await page.getByTestId('new-cocktail').click();
    await page.getByTestId('cocktail-name').fill('Paloma');
    await expect.poll(() => rows.map((r) => r.name)).toEqual(['House Negroni', 'Paloma']);

    await page.getByTestId('delete-cocktail').click();
    await expect.poll(() => rows.map((r) => r.name)).toEqual(['House Negroni']);
  });
});

test.describe('Add a bottle', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('the button only shows when signed in', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('add-bottle-open')).toHaveCount(0);
  });

  test('add a wine: pick Wine, then Rosé, and it opens in the Wine tab', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    await openApp(page);

    await page.getByTestId('add-bottle-open').click();
    await page.getByTestId('add-category-wine').click();
    await page.getByTestId('add-type-select').selectOption('Rosé');
    await page.getByTestId('add-name').fill('Whispering Angel');
    await page.getByTestId('add-cost').fill('22');
    await page.getByTestId('add-save').click();

    await expect(page.getByTestId('add-bottle-success')).toHaveText('Added Whispering Angel to your Wine list.');
    await expect(page.getByTestId('tab-wine')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('my-type-group-name')).toHaveText(['Rosé']);
    await expect(page.getByTestId('calc-spirit-name')).toHaveText('Whispering Angel');
    // $22 for 750 ml, 5 oz glass = $4.34
    await expect(page.getByTestId('pour-cost')).toHaveText('$4.34');
  });

  test('a type that is not on the list can be typed in', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    await openApp(page);

    await page.getByTestId('add-bottle-open').click();
    await page.getByTestId('add-category-spirit').click();
    await page.getByTestId('add-type-select').selectOption({ label: 'Other (type your own)' });
    await page.getByTestId('add-type-custom').fill('Fernet');
    await page.getByTestId('add-name').fill('Fernet-Branca');
    await page.getByTestId('add-cost').fill('32');
    await page.getByTestId('add-save').click();

    await expect(page.getByTestId('my-type-group-name')).toHaveText(['Fernet']);
    await expect(page.getByTestId('my-bottle-item').filter({ hasText: 'Fernet-Branca' })).toContainText('your price $32.00');
  });

  test('add a case of beer: it opens in the Beer tab at the per-can cost', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    await openApp(page);

    await page.getByTestId('add-bottle-open').click();
    await page.getByTestId('add-category-beer').click();
    await page.getByTestId('add-beer-case').click();
    await page.getByTestId('add-type-select').selectOption('IPA');
    await page.getByTestId('add-name').fill('Cigar City Jai Alai');
    await page.getByTestId('add-units').fill('24');
    await page.getByTestId('add-cost').fill('38');
    await expect(page.getByTestId('add-bottle-dialog')).toContainText('$1.58 per bottle or can');
    await page.getByTestId('add-save').click();

    await expect(page.getByTestId('tab-beer')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('my-beer-type')).toHaveText(['IPA']);
    await expect(page.getByTestId('my-beer-item')).toContainText('case of 24');
    await expect(page.getByTestId('beer-unit-cost')).toHaveText('$1.58');
  });

  test('add a draft keg: it opens on the keg price', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    await openApp(page);

    await page.getByTestId('add-bottle-open').click();
    await page.getByTestId('add-category-beer').click();
    await page.getByTestId('add-beer-keg').click();
    await page.getByTestId('add-type-select').selectOption('Lager');
    await page.getByTestId('add-name').fill('House Lager');
    await page.getByTestId('add-cost').fill('180');
    await page.getByTestId('add-save').click();

    await expect(page.getByTestId('my-beer-item')).toContainText('keg $180.00');
    // $180 half barrel, 16 oz pour = $1.45
    await expect(page.getByTestId('beer-pour-cost')).toHaveText('$1.45');
  });

  test('missing cost is caught before saving', async ({ page }) => {
    await signInAs(page, 'manager@testbar.com');
    await mockPriceItems(page, []);
    await openApp(page);

    await page.getByTestId('add-bottle-open').click();
    await page.getByTestId('add-name').fill('Mystery bottle');
    await page.getByTestId('add-save').click();
    await expect(page.getByTestId('add-error')).toHaveText('Enter the bottle cost.');
  });
});
