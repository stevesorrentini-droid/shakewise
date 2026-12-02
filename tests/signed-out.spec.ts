import { test, expect, type Page } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/**
 * Everything works without an account: adding bottles, building a list, Menu check-up and
 * cocktails. Signing in is what saves the list. Until then it lasts while the tab is open.
 */

async function addBottle(page: Page, name: string, cost: string) {
  await page.getByTestId('add-bottle-open').click();
  await page.getByTestId('add-name').fill(name);
  await page.getByTestId('add-cost').fill(cost);
  await page.getByTestId('add-save').click();
}

/** Nothing signed out may ever reach the database. */
async function noDatabaseCalls(page: Page) {
  const calls: string[] = [];
  await page.route(`https://${ref}.supabase.co/rest/v1/**`, (route) => {
    calls.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    return route.fulfill({ json: [] });
  });
  return calls;
}

test.describe('Without signing in', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('add bottles and build a list, with a clear "not saved yet" until you sign in', async ({ page }) => {
    const calls = await noDatabaseCalls(page);
    await openApp(page);
    await expect(page.getByTestId('unsaved-banner')).toHaveCount(0); // nothing to save yet

    await addBottle(page, 'Buffalo Trace', '26.50');
    await expect(page.getByTestId('add-bottle-success')).toHaveText('Added Buffalo Trace to your Spirits list.');
    await expect(page.getByTestId('calc-spirit-name')).toHaveText('Buffalo Trace');
    await expect(page.getByTestId('unsaved-banner')).toContainText('Not saved yet: your 1 bottle is only here until you close this tab.');

    await addBottle(page, 'Campari', '31');
    await expect(page.getByTestId('unsaved-banner')).toContainText('your 2 bottles are only here');
    await expect(page.getByTestId('my-price-list')).toContainText('Buffalo Trace');
    await expect(page.getByTestId('my-price-list')).toContainText('Campari');
    expect(calls).toEqual([]);
  });

  test('the list survives a refresh of the same tab', async ({ page }) => {
    await noDatabaseCalls(page);
    await openApp(page);
    await addBottle(page, 'Buffalo Trace', '26.50');
    await expect(page.getByTestId('unsaved-banner')).toBeVisible();

    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor();
    await expect(page.getByTestId('my-price-list')).toContainText('Buffalo Trace');
  });

  test('a new tab starts empty: signing in is what saves', async ({ context }) => {
    const first = await context.newPage();
    await noDatabaseCalls(first);
    await openApp(first);
    await addBottle(first, 'Buffalo Trace', '26.50');
    await expect(first.getByTestId('unsaved-banner')).toBeVisible();

    const second = await context.newPage();
    await noDatabaseCalls(second);
    await openApp(second);
    await expect(second.getByTestId('my-price-list')).not.toContainText('Buffalo Trace');
  });

  test('the same checks as signed in: duplicates and bad prices are caught', async ({ page }) => {
    await noDatabaseCalls(page);
    await openApp(page);
    await addBottle(page, 'Buffalo Trace', '26.50');
    await expect(page.getByTestId('add-bottle-success')).toBeVisible();

    await addBottle(page, ' buffalo trace ', '27');
    await expect(page.getByTestId('add-error')).toHaveText(
      'Buffalo Trace (750 ml) is already on your list. Pick it to update its price instead.',
    );
  });

  test('your bottles show in Menu check-up and in the cocktail builder', async ({ page }) => {
    await noDatabaseCalls(page);
    await openApp(page);
    await addBottle(page, 'Buffalo Trace', '26.50');
    await expect(page.getByTestId('add-bottle-success')).toBeVisible();

    await page.getByTestId('tab-menu').click();
    await expect(page.getByTestId('menu-line-name').filter({ hasText: 'Buffalo Trace' })).toHaveCount(1);
    await expect(page.getByTestId('menu-add-bottles-note')).toHaveCount(0);

    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('add-bottle-to-cocktail').locator('option').first()).toHaveText('+ Add from your bottles');
    await expect(page.getByTestId('add-bottle-to-cocktail').locator('optgroup[label="Your spirits"] option')).toHaveText(['Buffalo Trace · $26.50']);
  });

  test('"Sign in to save" opens the email form', async ({ page }) => {
    await noDatabaseCalls(page);
    await openApp(page);
    await addBottle(page, 'Buffalo Trace', '26.50');
    await page.getByTestId('unsaved-sign-in').click();
    await expect(page.getByTestId('sign-in-email')).toBeFocused();
  });
});

test.describe('Signing in saves the list', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('bottles from before signing in move into the account, keeping their ids so cocktails stay linked', async ({ page }) => {
    // Add while signed out.
    await noDatabaseCalls(page);
    await openApp(page);
    await addBottle(page, 'Buffalo Trace', '26.50');
    await addBottle(page, 'Campari', '31');
    await expect(page.getByTestId('unsaved-banner')).toContainText('your 2 bottles');
    const localIds = await page.evaluate(() =>
      (JSON.parse(sessionStorage.getItem('shakewise.unsavedBottles.v1') ?? '[]') as { id: string }[]).map((b) => b.id),
    );
    expect(localIds).toHaveLength(2);

    // The account already has Campari: it's kept once, not doubled.
    const rows: Row[] = [{ id: 'acct-campari', name: 'Campari', category: 'spirit', type: '', format: 'bottle', size_ml: 750, cost: 30 }];
    await page.unrouteAll();
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, rows);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await page.reload();
    await page.locator('[data-hydrated="true"]').waitFor();

    await expect(page.getByTestId('price-list-notice')).toHaveText('Saved 2 bottles from before you signed in to your account.');
    await expect(page.getByTestId('unsaved-banner')).toHaveCount(0);
    expect(rows.map((r) => r.name).sort()).toEqual(['Buffalo Trace', 'Campari']);
    expect(rows.find((r) => r.name === 'Buffalo Trace')?.id).toBe(localIds[0]);
    expect(await page.evaluate(() => sessionStorage.getItem('shakewise.unsavedBottles.v1'))).toBeNull();
  });
});
