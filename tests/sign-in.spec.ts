import { test, expect, type Page, type Route } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs, waitForApp, type Row } from './helpers';

/** Signing in and out: the email link, shared computers, and the same account on two devices. */

const USER_ID = '00000000-0000-0000-0000-000000000001';

/** Fakes Supabase's sign-in server and records each call. */
async function mockAuthServer(page: Page, calls: string[]) {
  await page.route(`https://${ref}.supabase.co/auth/v1/**`, (route: Route) => {
    const url = new URL(route.request().url());
    calls.push(`${route.request().method()} ${url.pathname.replace('/auth/v1', '')}${url.search}`);
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204, body: '' });
    if (url.pathname.endsWith('/user')) {
      return route.fulfill({
        json: { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'link@testbar.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
      });
    }
    return route.fulfill({ status: 400, json: { error: 'unexpected call in test' } });
  });
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: [] }));
}

type CocktailRow = { id: string; name: string; ingredients: unknown[]; sell_price: number | null; target_pct: number | null };
const negroni: CocktailRow = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'House Negroni',
  ingredients: [{ id: 'a', name: 'Gin', quantity: '1', unit: 'oz', price: '30', size: '1', buyUnit: 'L' }],
  sell_price: 13,
  target_pct: 20,
};

/** A shared fake cocktails table. `writes` records each save with the key it was sent with. */
async function mockCocktails(page: Page, rows: CocktailRow[], writes: string[] = []) {
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: rows });
    if (req.method() === 'POST') {
      const signedIn = (req.headers()['authorization'] ?? '').includes('test-access-token');
      for (const r of req.postDataJSON() as CocktailRow[]) {
        writes.push(`${r.name} (${signedIn ? 'signed in' : 'SIGNED OUT'})`);
        const i = rows.findIndex((x) => x.id === r.id);
        if (i >= 0) rows[i] = r;
        else rows.push(r);
      }
      return route.fulfill({ status: 201, json: [] });
    }
    return route.fulfill({ status: 204 });
  });
}

/** What happens when someone switches back to this tab (from another app, tab or device). */
const comeBackToTab = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

const sessionKey = `sb-${ref}-auth-token`;

test.describe('Signing in and out', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('signing out only signs out this device, not your phone or the bar laptop', async ({ page }) => {
    const calls: string[] = [];
    await signInAs(page, 'owner@testbar.com');
    await mockAuthServer(page, calls);
    await mockPriceItems(page, []);
    await mockCocktails(page, [negroni]);
    await openApp(page);
    await page.getByTestId('sign-out').click();

    await expect(page.getByTestId('sign-in-open')).toBeVisible();
    expect(calls).toContain('POST /logout?scope=local');
  });

  test('the email link signs you in and its token never stays in the address bar or browser history', async ({ page }) => {
    const calls: string[] = [];
    await mockAuthServer(page, calls);
    await mockPriceItems(page, []);
    await mockCocktails(page, [negroni]);
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    // Shaped like the real token (a JWT), which the sign-in library checks before using it.
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, exp: expiresAt, role: 'authenticated' })}.c2lnbmF0dXJl`;
    await page.goto('about:blank');
    await page.goto(`/#access_token=${token}&expires_at=${expiresAt}&expires_in=3600&refresh_token=link-refresh&token_type=bearer&type=magiclink`);
    await waitForApp(page);

    await expect(page.getByTestId('account-signed-in')).toContainText('link@testbar.com');
    await expect(page.getByTestId('link-signed-in')).toContainText("You're signed in");
    expect(page.url()).not.toContain('token');
    // The link was moved aside before analytics started, and nothing of it is left behind.
    expect(await page.evaluate(() => sessionStorage.getItem('shakewise:sign-in-link'))).toBeNull();

    // Someone at the same computer presses Back after you sign out.
    await page.getByTestId('sign-out').click();
    await expect(page.getByTestId('sign-in-open')).toBeVisible();
    await page.goBack();
    expect(page.url()).not.toContain('access_token');
  });

  test('an expired or already-used email link says so and offers a new one', async ({ page }) => {
    await mockAuthServer(page, []);
    await page.goto('/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    await waitForApp(page);

    await expect(page.getByTestId('sign-in-message')).toHaveText(
      'That sign-in link has expired or was already used. Enter your email for a new one.',
    );
    await expect(page.getByTestId('sign-in-email')).toBeVisible();
    expect(page.url()).not.toContain('error');
  });

  test('an edit made just before signing out is saved to your account first', async ({ page }) => {
    const writes: string[] = [];
    await signInAs(page, 'owner@testbar.com');
    await mockAuthServer(page, []);
    await mockPriceItems(page, []);
    await mockCocktails(page, [{ ...negroni }], writes);
    await openApp(page);
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-name')).toHaveValue('House Negroni');

    await page.getByTestId('cocktail-name').fill('Negroni Bianco');
    await page.getByTestId('sign-out').click(); // well inside the 0.7 s save delay

    await expect(page.getByTestId('sign-in-open')).toBeVisible();
    await expect.poll(() => writes).toEqual(['Negroni Bianco (signed in)']);
  });

  test('after signing out in another tab, coming back to this one shows you signed out', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockAuthServer(page, []);
    await mockPriceItems(page, [{ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5 }]);
    await mockCocktails(page, [negroni]);
    await openApp(page);
    await expect(page.getByTestId('account-signed-in')).toBeVisible();

    // The other tab signed out while this one was asleep in the back/forward cache, so it missed the news.
    await page.evaluate((key) => window.localStorage.removeItem(key), sessionKey);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));

    await expect(page.getByTestId('sign-in-open')).toBeVisible();
    await page.getByTestId('tab-menu').click();
    await expect(page.getByText('Buffalo Trace')).toHaveCount(0);
  });
});

test.describe('The same account on two devices', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const buffalo = (): Row => ({ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, menu_price: 12 });

  async function twoDevices(browser: import('@playwright/test').Browser, rows: Row[], cocktails: CocktailRow[]) {
    const pages: Page[] = [];
    for (let i = 0; i < 2; i++) {
      const page = await (await browser.newContext()).newPage();
      await signInAs(page, 'owner@testbar.com');
      await mockAuthServer(page, []);
      await mockPriceItems(page, rows);
      await mockCocktails(page, cocktails);
      await openApp(page);
      pages.push(page);
    }
    return pages;
  }

  test('a bottle added on the laptop shows on the phone when you switch back to it, no reload', async ({ browser }) => {
    const [laptop, phone] = await twoDevices(browser, [buffalo()], [negroni]);
    await laptop.getByTestId('add-bottle-open').click();
    await laptop.getByTestId('add-name').fill('Plymouth Gin');
    await laptop.getByTestId('add-cost').fill('24');
    await laptop.getByTestId('add-save').click();
    await expect(laptop.getByTestId('add-bottle-dialog')).toHaveCount(0);

    await phone.getByTestId('tab-menu').click();
    await expect(phone.getByTestId('menu-line-name').filter({ hasText: 'Plymouth Gin' })).toHaveCount(0);
    await comeBackToTab(phone);
    await expect(phone.getByTestId('menu-line-name').filter({ hasText: 'Plymouth Gin' })).toHaveCount(1);
  });

  test('a cocktail renamed on the laptop shows on the phone when you switch back to it', async ({ browser }) => {
    const cocktails = [{ ...negroni }];
    const [laptop, phone] = await twoDevices(browser, [], cocktails);
    await phone.getByTestId('tab-cocktails').click();
    await expect(phone.getByTestId('cocktail-name')).toHaveValue('House Negroni');

    await laptop.getByTestId('tab-cocktails').click();
    await laptop.getByTestId('cocktail-name').fill('Negroni Sbagliato');
    await expect(laptop.getByTestId('cocktail-sync-status')).toContainText(/saved/i);

    await comeBackToTab(phone);
    await expect(phone.getByTestId('cocktail-name')).toHaveValue('Negroni Sbagliato');
  });

  test('changing a bottle that was deleted on the other device explains what happened', async ({ browser }) => {
    const rows = [buffalo()];
    const [, phone] = await twoDevices(browser, rows, []);
    await phone.getByTestId('tab-menu').click();
    const line = phone.getByTestId('menu-line').filter({ hasText: 'Buffalo Trace' });
    await expect(line).toHaveCount(1);

    rows.length = 0; // deleted on the laptop
    await line.getByTestId('menu-line-price').fill('15');
    await line.getByTestId('menu-line-price').press('Enter');

    await expect(phone.getByTestId('price-list-notice')).toHaveText(
      'Buffalo Trace was removed on another device, so your change wasn’t saved. Your list is up to date now.',
    );
    await expect(phone.getByTestId('menu-line-name').filter({ hasText: 'Buffalo Trace' })).toHaveCount(0);
  });
});
