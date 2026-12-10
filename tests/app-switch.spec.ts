import { test, expect } from '@playwright/test';
import { mockVenues, openApp, ref, searwiseUrl, signInAs, TEST_VENUE } from './helpers';

/** Moving between Shakewise and Searwise signed in, with Supabase and Searwise faked. */

const PASS = 'a3f9c2'.repeat(9) + 'ab';
const SECOND_VENUE = { ...TEST_VENUE, id: '88888888-8888-4888-8888-888888888888', name: 'Rooftop' };
const SEARWISE = searwiseUrl();

function session(email: string) {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'email' }, user_metadata: { role: 'manager' }, created_at: new Date().toISOString() },
  };
}

test.describe('Arriving from Searwise', () => {
  test.skip(!ref, 'Accounts are not configured');

  test('a one-time pass signs you in on the same venue, skips The Pass, and leaves the address clean', async ({ page }) => {
    const verified: unknown[] = [];
    await page.route(`https://${ref}.supabase.co/auth/v1/verify**`, (r) => {
      verified.push(r.request().postDataJSON());
      return r.fulfill({ json: session('chef@example.com') });
    });
    await page.route(`https://${ref}.supabase.co/rest/v1/pro_codes**`, (r) => r.fulfill({ json: [] }));
    await page.route('**/api/welcome', (r) => r.fulfill({ json: { sent: false, reason: 'test' } }));
    await mockVenues(page, [{ ...TEST_VENUE }, { ...SECOND_VENUE }]);
    await page.goto(`/#handoff=${PASS}&venue=${SECOND_VENUE.id}`);

    await expect(page.getByTestId('account-signed-in')).toContainText('chef@example.com');
    await expect(page.getByTestId('venue-name')).toHaveText('Rooftop');
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    expect(verified[0]).toMatchObject({ token_hash: PASS, type: 'magiclink' });
    expect(page.url()).not.toContain('handoff');
  });

  test('a pass that was already used says so, and you can sign in by email', async ({ page }) => {
    await page.route(`https://${ref}.supabase.co/auth/v1/verify**`, (r) =>
      r.fulfill({ status: 403, json: { code: 'otp_expired', msg: 'Email link is invalid or has expired' } }),
    );
    await page.goto(`/#handoff=${PASS}`);
    await expect(page.getByText("Switching apps didn't sign you in here")).toBeVisible();
    await expect(page.getByTestId('account-signed-in')).toHaveCount(0);
    expect(page.url()).not.toContain('handoff');
  });
});

test.describe('Going to Searwise', () => {
  test.skip(!ref || !SEARWISE, 'Set NEXT_PUBLIC_SEARWISE_URL to turn the switch on');

  test('signed in, the switch asks for a pass and opens Searwise with it', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    const asked: { auth: string; body: unknown }[] = [];
    await page.route('**/api/switch', (r) => {
      asked.push({ auth: r.request().headers()['authorization'], body: r.request().postDataJSON() });
      return r.fulfill({ json: { url: `${SEARWISE}/#handoff=${PASS}&venue=${TEST_VENUE.id}` } });
    });
    await page.route(`${SEARWISE}/**`, (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Searwise</h1>' }));
    await openApp(page);
    await expect(page.getByTestId('venue-name')).toHaveText('Test Bar');

    await page.getByTestId('app-switch').click();
    await page.waitForURL((u) => u.href.startsWith(SEARWISE!));
    expect(page.url()).toBe(`${SEARWISE}/#handoff=${PASS}&venue=${TEST_VENUE.id}`);
    expect(asked[0]).toEqual({ auth: 'Bearer test-access-token', body: { venueId: TEST_VENUE.id } });
  });

  test('if the pass fails, or points anywhere else, Searwise opens plain (sign in there)', async ({ page }) => {
    await signInAs(page, 'chef@example.com');
    await page.route('**/api/switch', (r) => r.fulfill({ json: { url: 'https://evil.example/#handoff=x' } }));
    await page.route(`${SEARWISE}/**`, (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Searwise</h1>' }));
    await openApp(page);
    await page.getByTestId('app-switch').click();
    await page.waitForURL((u) => u.href.startsWith(SEARWISE!));
    expect(page.url()).toBe(`${SEARWISE}/`);
  });

  test('the switch API refuses anyone not signed in', async ({ request }) => {
    const none = await request.post('/api/switch', { data: { venueId: TEST_VENUE.id } });
    expect([401, 503]).toContain(none.status());
  });
});
