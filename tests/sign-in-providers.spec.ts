import { test, expect, type Page, type Route } from '@playwright/test';
import { mockEmptyTables, mockPriceItems, openApp, ref, skipArrival, waitForApp } from './helpers';

/** "Continue with Google / Apple": off until turned on, gone where Google refuses, and back signed in. */

const USER_ID = '00000000-0000-4000-8000-0000000000a1';

async function mockAuthServer(page: Page, authorize: string[]) {
  const metadata: Record<string, unknown> = {};
  await page.route(`https://${ref}.supabase.co/auth/v1/**`, (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/authorize')) {
      authorize.push(`${url.searchParams.get('provider')} → ${url.searchParams.get('redirect_to')}`);
      // Google said yes: back to the site with the session in the address, as Supabase does.
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, exp, role: 'authenticated' })}.c2lnbmF0dXJl`;
      const back = `${url.searchParams.get('redirect_to')}#access_token=${token}&expires_at=${exp}&expires_in=3600&provider_token=google-token&refresh_token=oauth-refresh&token_type=bearer`;
      // A page that sends the browser back (WebKit in Playwright can't fake a 302 redirect).
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
    }
    if (url.pathname.endsWith('/user')) {
      // A PUT saves the manager / bartender choice; it comes back merged in, as the real one does.
      if (route.request().method() === 'PUT') Object.assign(metadata, (route.request().postDataJSON() as { data?: object }).data);
      return route.fulfill({
        json: { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'owner@gmail.com', app_metadata: { provider: 'google' }, user_metadata: metadata, created_at: new Date().toISOString() },
      });
    }
    return route.fulfill({ status: 400, json: { error: 'unexpected call in test' } });
  });
  await mockEmptyTables(page);
}

test.describe('Continue with Google / Apple', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('off until turned on: just the email', async ({ page }) => {
    await mockAuthServer(page, []);
    await openApp(page);
    await page.getByTestId('sign-in-open').click();
    await expect(page.getByTestId('sign-in-email')).toBeVisible();
    await expect(page.getByTestId('sign-in-providers')).toHaveCount(0);
  });

  test('turned on: one tap to Google and back, signed in, with nothing left in the address', async ({ page }) => {
    const authorize: string[] = [];
    await mockAuthServer(page, authorize);
    await mockPriceItems(page, []);
    await openApp(page, '/?signin=google,apple');
    await page.getByTestId('sign-in-open').click();
    await expect(page.getByTestId('sign-in-google')).toHaveText('Continue with Google');
    await expect(page.getByTestId('sign-in-apple')).toHaveText('Continue with Apple');

    await page.getByTestId('sign-in-google').click();
    await expect(page.getByTestId('role-chooser')).toBeVisible(); // started from the header: a first sign-in asks how they use it
    await expect(page.getByTestId('account-signed-in')).toContainText('owner@gmail.com');
    await expect(page.getByTestId('link-signed-in')).toContainText("You're signed in");
    expect(authorize[0]).toMatch(/^google → http:\/\/[^/]+\/$/);
    expect(page.url()).not.toContain('token');
  });

  test('started from the Inventory demo, Google brings you back to Inventory, not Costing', async ({ page }) => {
    await mockAuthServer(page, []);
    await mockPriceItems(page, []);
    await openApp(page, '/?signin=google');
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('count-save').click(); // the demo asks to sign in at Save
    await page.getByTestId('inventory-google').click();
    await waitForApp(page);
    await expect(page.getByTestId('account-signed-in')).toContainText('owner@gmail.com');
    await expect(page.getByTestId('inventory-empty')).toBeVisible(); // a new account: the ways to add bottles
    await expect(page.getByTestId('tab-spirits')).toHaveCount(0);
  });

  test('started from the header, Google brings a manager to The Pass, and the venue opens on Costing', async ({ page }) => {
    await mockAuthServer(page, []);
    await mockPriceItems(page, []);
    await openApp(page, '/?signin=google');
    await page.getByTestId('sign-in-open').click();
    await page.getByTestId('sign-in-google').click();
    await page.getByTestId('role-manager').click();
    await expect(page.getByTestId('the-pass')).toBeVisible();
    await expect(page.getByTestId('account-signed-in')).toContainText('owner@gmail.com');
    await page.getByTestId('venue-card-open').click();
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
    await expect(page.getByTestId('inventory-view')).toHaveCount(0);
  });

  test('turned off again with ?signin=off', async ({ page }) => {
    await mockAuthServer(page, []);
    await openApp(page, '/?signin=apple');
    await openApp(page, '/?signin=off');
    await page.getByTestId('sign-in-open').click();
    await expect(page.getByTestId('sign-in-providers')).toHaveCount(0);
  });

  test('a cancelled sign-in comes back with a plain message, and the address is cleaned', async ({ page }) => {
    await mockAuthServer(page, []);
    await page.goto('/?error=access_denied&error_code=access_denied&error_description=User+cancelled&utm_source=ig');
    await waitForApp(page);
    await expect(page.getByText("That sign-in didn't work. Try again, or enter your email for a link.")).toBeVisible();
    expect(page.url()).not.toContain('error');
    expect(page.url()).toContain('utm_source=ig');
  });
});

test.describe('Continue with Google / Apple inside Instagram', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US)',
  });

  test('Google is left out (it refuses in app browsers) and says how to get it; Apple stays', async ({ page }) => {
    await mockAuthServer(page, []);
    await openApp(page, '/?signin=google,apple');
    await skipArrival(page);
    await page.getByTestId('sign-in-open').click();
    await expect(page.getByTestId('sign-in-apple')).toBeVisible();
    await expect(page.getByTestId('sign-in-google')).toHaveCount(0);
    await expect(page.getByTestId('sign-in-google-in-app')).toContainText("Google sign-in doesn't work inside Instagram's browser");
  });
});
