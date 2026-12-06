import { test, expect, type Page } from '@playwright/test';
import { TEST_VENUE, mockPriceItems, openApp, ref, signInAs } from './helpers';

/**
 * Try it with a sample: Scan an invoice and Import bottle list can be tried on a built-in sample
 * before signing in (a visitor who wanted to see the result gave up at the sign-in form).
 * The sample never calls the AI and never saves anything.
 */

const SUBSCRIPTION = [{ user_id: '00000000-0000-0000-0000-000000000001', venue_id: TEST_VENUE.id, status: 'active', cancel_at_period_end: false, current_period_end: null, cancel_at: null }];

/** Every request that would read a file with the AI or write to the database. */
function watchCalls(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', (r) => {
    const url = r.url();
    if (url.includes('/api/invoices/read') || url.includes('/api/bottles/import') || url.includes('/api/billing/checkout')) calls.push(url);
    if (url.includes('/rest/v1/') && r.method() !== 'GET') calls.push(`${r.method()} ${url}`);
  });
  return calls;
}

const line = (page: Page, mode: string, name: string) =>
  page.getByTestId(`${mode}-line`).filter({ has: page.locator(`input[value="${name}"]`) });

test.describe('Try it with a sample', () => {
  test('signed out: a sample invoice shows the review, then the drinks the price rises push over target, with nothing saved', async ({ page }) => {
    const calls = watchCalls(page);
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await expect(page.getByTestId('invoice-sample-offer')).toContainText('See it work on a sample invoice first.');
    // Signing in is still right there for anyone ready to scan their own.
    await expect(page.getByTestId('invoice-signed-out')).toContainText('Sign in to scan invoices.');

    await page.getByTestId('invoice-sample').click();
    await expect(page.getByTestId('invoice-sample-banner')).toContainText('nothing is saved');
    await expect(page.getByTestId('invoice-review-summary')).toContainText('Gulf Coast Beverage Co. · Sample invoice · 7 lines');
    await expect(line(page, 'invoice', 'Buffalo Trace').getByTestId('invoice-line-match')).toHaveText('Updates your Buffalo Trace: $28.00 → $33.50');
    await expect(line(page, 'invoice', 'Carpano Antica Formula').getByTestId('invoice-line-match')).toHaveText('New bottle');
    await expect(line(page, 'invoice', 'Fuel surcharge').getByTestId('invoice-line-include')).not.toBeChecked();

    await expect(page.getByTestId('invoice-save')).toHaveText('Save 6 (sample)');
    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-summary')).toHaveText('1 new bottle and 5 price updates. This was a sample, so nothing was saved.');
    await expect(page.getByTestId('invoice-alerts-rises')).toHaveText('Cost went up on Buffalo Trace and Campari.');
    await expect(page.getByTestId('invoice-alerts-headline')).toHaveText('2 drinks now over target');
    await expect(page.getByTestId('invoice-alerts-name')).toHaveText(['Old Fashioned', 'Negroni']);

    // The one-tap fix is shown working, but only on screen.
    await page.getByTestId('invoice-alerts-fix').first().click();
    await expect(page.getByTestId('invoice-alerts-fixed')).toHaveCount(1);

    // Ready for their own: back to signing in.
    await page.getByTestId('invoice-sample-own').click();
    await expect(page.getByTestId('invoice-sign-in-email')).toBeVisible();
    await expect(page.getByTestId('invoice-sample-offer')).toBeVisible();

    expect(calls).toEqual([]);
    // Nothing joined the visitor's own bottles either.
    expect(await page.evaluate(() => sessionStorage.getItem('shakewise.unsavedBottles.v1'))).toBeNull();
  });

  test('signed out: a sample bottle list shows how a messy sheet is read, with notes where it guessed', async ({ page }) => {
    const calls = watchCalls(page);
    await openApp(page);
    await page.getByTestId('import-open').click();
    await expect(page.getByTestId('import-sample-offer')).toContainText('See it work on a sample bottle list first.');
    await page.getByTestId('import-sample').click();

    await expect(page.getByTestId('import-review-summary')).toContainText('Sample bottle list · 10 bottles');
    await expect(line(page, 'import', 'Buffalo Trace').getByTestId('import-line-source')).toHaveText('The sheet said: BUFF TRACE 750 · 27.99');
    await expect(line(page, 'import', 'Espolòn Blanco').getByTestId('import-line-note')).toContainText('No size on the sheet');
    await expect(line(page, 'import', 'Straws (box)').getByTestId('import-line-include')).not.toBeChecked();

    await page.getByTestId('import-save').click();
    await expect(page.getByTestId('import-summary')).toHaveText('9 new bottles. This was a sample, so nothing was saved.');
    await expect(page.getByTestId('import-alerts')).toHaveCount(0);
    await page.getByTestId('import-sample-own').click();
    await expect(page.getByTestId('import-sign-in-email')).toBeVisible();
    expect(calls).toEqual([]);
  });

  test('a sample line with its price cleared is held back with the reason, like a real one', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-sample').click();
    await line(page, 'invoice', 'Campari').getByTestId('invoice-line-price').fill('');
    await page.getByTestId('invoice-save').click();
    await expect(page.getByTestId('invoice-line')).toHaveCount(1);
    await expect(page.getByTestId('invoice-line-error')).toHaveText('Enter the price.');
    await expect(page.getByTestId('invoice-done')).toHaveCount(0);
  });

  test('Back leaves the sample, and trying again starts fresh', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await page.getByTestId('invoice-sample').click();
    await line(page, 'invoice', 'Buffalo Trace').getByTestId('invoice-line-price').fill('99');
    await page.getByTestId('invoice-back').click();
    await expect(page.getByTestId('invoice-sample-offer')).toBeVisible();
    await page.getByTestId('invoice-sample').click();
    await expect(line(page, 'invoice', 'Buffalo Trace').getByTestId('invoice-line-match')).toHaveText('Updates your Buffalo Trace: $28.00 → $33.50');
  });

  test.describe('signed in', () => {
    test.skip(!ref, 'Supabase is not configured in .env.local');

    async function signedIn(page: Page, opts: { billing?: boolean; subscription?: unknown[] } = {}) {
      await signInAs(page, 'owner@testbar.com');
      await mockPriceItems(page, [
        { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, menu_price: 9 },
      ]);
      await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (r) => r.fulfill({ json: [] }));
      await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: opts.subscription ?? [] }));
      await openApp(page, opts.billing ? '/?billing=preview' : '/');
    }

    test('billing on, not Pro: the lock offers the sample too, and it never touches your own list or checkout', async ({ page }) => {
      const calls = watchCalls(page);
      await signedIn(page, { billing: true });
      await page.getByTestId('import-open').click();
      await expect(page.getByTestId('import-locked')).toBeVisible();
      await page.getByTestId('import-sample').click();
      // Matched against the sample bar, not your bottles: your Buffalo Trace isn't "updated".
      await expect(line(page, 'import', 'Buffalo Trace').getByTestId('import-line-match')).toHaveText('New bottle');
      await page.getByTestId('import-save').click();
      await expect(page.getByTestId('import-summary')).toContainText('This was a sample, so nothing was saved.');
      await page.getByTestId('import-sample-own').click();
      await expect(page.getByTestId('import-locked')).toBeVisible();
      expect(calls).toEqual([]);
    });

    test('with access, the dialog goes straight to choosing a file (no sample offer)', async ({ page }) => {
      await signedIn(page, { billing: true, subscription: SUBSCRIPTION });
      await page.getByTestId('import-open').click();
      await expect(page.getByTestId('import-choose')).toBeVisible();
      await expect(page.getByTestId('import-sample')).toHaveCount(0);
      await page.getByRole('button', { name: 'Close' }).click();
      await page.getByTestId('invoice-open').click();
      await expect(page.getByTestId('invoice-choose')).toBeVisible();
      await expect(page.getByTestId('invoice-sample')).toHaveCount(0);
    });
  });
});
