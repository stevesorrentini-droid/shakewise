import { test, expect, type Download, type Page, type Route } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs } from './helpers';

/**
 * Staff spec sheets: glass, ice, method, garnish and steps on each cocktail (free to fill in), and a
 * printable PDF of recipe cards with no costs on it (Pro, free during the beta).
 */

type CocktailRow = { id: string; name: string; ingredients: unknown[]; sell_price: number | null; target_pct: number | null; spec?: Record<string, string> };

const negroni = (): CocktailRow => ({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'House Negroni',
  ingredients: [
    { id: 'a', name: 'Gin', quantity: '1', unit: 'oz', price: '30', size: '1', buyUnit: 'L' },
    { id: 'b', name: 'Campari', quantity: '1', unit: 'oz', price: '28', size: '750', buyUnit: 'ml' },
  ],
  sell_price: 13,
  target_pct: 20,
  spec: {},
});

async function mockCocktails(page: Page, rows: CocktailRow[]) {
  const saves: CocktailRow[] = [];
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: rows });
    if (req.method() === 'POST') {
      for (const r of req.postDataJSON() as CocktailRow[]) {
        saves.push(r);
        const i = rows.findIndex((x) => x.id === r.id);
        if (i >= 0) rows[i] = r;
        else rows.push(r);
      }
      return route.fulfill({ status: 201, json: [] });
    }
    return route.fulfill({ status: 204 });
  });
  return saves;
}

async function signedIn(page: Page, rows: CocktailRow[], opts: { billing?: boolean } = {}) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, []);
  const saves = await mockCocktails(page, rows);
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
  await openApp(page, opts.billing ? '/?billing=preview' : '/');
  await page.getByTestId('tab-cocktails').click();
  return saves;
}

async function pdfText(download: Download): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('latin1');
}

test.describe('Spec sheets', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('the example shows a filled-in spec, so it is clear what goes there', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('spec-glass')).toHaveValue('Rocks');
    await expect(page.getByTestId('spec-method')).toHaveValue('Stirred');
    await expect(page.getByTestId('spec-steps')).toHaveValue(/Stir 30 seconds/);
  });

  test('a spec is saved to the account with the cocktail', async ({ page }) => {
    const saves = await signedIn(page, [negroni()]);
    await page.getByTestId('spec-glass').fill('Rocks');
    await page.getByTestId('spec-ice').fill('Large cube');
    await page.getByTestId('spec-method').fill('Stirred');
    await page.getByTestId('spec-garnish').fill('Orange peel');
    await page.getByTestId('spec-steps').fill('Stir 20 seconds\nStrain over a large cube');
    await expect(page.getByTestId('cocktail-sync-status')).toHaveText('Saved to your account.');
    await expect.poll(() => saves.at(-1)?.spec).toEqual({
      glass: 'Rocks',
      ice: 'Large cube',
      method: 'Stirred',
      garnish: 'Orange peel',
      steps: 'Stir 20 seconds\nStrain over a large cube',
    });
  });

  test('download this cocktail, or all of them, as a PDF with no prices on it', async ({ page }) => {
    const second = { ...negroni(), id: '33333333-3333-4333-8333-333333333333', name: 'Boulevardier', spec: { glass: 'Coupe', method: 'Stirred' } };
    await signedIn(page, [{ ...negroni(), spec: { glass: 'Rocks', garnish: 'Orange peel', steps: 'Stir\nStrain' } }, second]);

    const [one] = await Promise.all([page.waitForEvent('download'), page.getByTestId('spec-sheet-one').click()]);
    expect(one.suggestedFilename()).toBe('house-negroni-spec.pdf');
    const text = await pdfText(one);
    for (const s of ['House Negroni', '1 oz Gin', '1 oz Campari', 'Glass: Rocks', 'Garnish: Orange peel', 'Strain']) expect(text, s).toContain(s);
    expect(text).not.toContain('Boulevardier');
    expect(text).not.toContain('$');

    const [all] = await Promise.all([page.waitForEvent('download'), page.getByTestId('spec-sheet-all').click()]);
    expect(all.suggestedFilename()).toBe('shakewise-spec-sheets.pdf');
    const both = await pdfText(all);
    expect(both).toContain('House Negroni');
    expect(both).toContain('Boulevardier');
    await expect(page.getByTestId('spec-sheet-all')).toHaveText('All 2 cocktails');
  });

  test('billing on, not Pro: the spec can be filled in, but downloading offers the upgrade', async ({ page }) => {
    await signedIn(page, [negroni()], { billing: true });
    await page.getByTestId('spec-glass').fill('Rocks');
    let downloaded = false;
    page.on('download', () => (downloaded = true));
    await page.getByTestId('spec-sheet-one').click();
    await expect(page.getByTestId('spec-sheet-note')).toHaveText('Printable spec sheets are part of Shakewise Pro.');
    await expect(page.getByTestId('spec-sheet-upgrade')).toBeVisible();
    expect(downloaded).toBe(false);
  });

  test('signed out: the spec stays on this device, and downloading says to sign in', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('spec-garnish').fill('Lemon peel');
    await page.getByTestId('spec-sheet-one').click();
    await expect(page.getByTestId('spec-sheet-sign-in-form')).toContainText('Sign in to download spec sheets.');
    await expect(page.getByTestId('spec-sheet-sign-in-email')).toBeFocused();
    await page.reload();
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('spec-garnish')).toHaveValue('Lemon peel');
  });
});
