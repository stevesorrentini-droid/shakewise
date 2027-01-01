import { test, expect, type Page } from '@playwright/test';
import { mockPriceItems, mockVenues, openApp, ref, skipArrival, TEST_VENUE, type Row } from './helpers';

/**
 * Turning visitors into accounts: the email box in the "Not saved yet" bar, the warning before
 * closing the tab, and "Email me this report". The sign-in link usually opens in a new tab, so
 * the tab the work was done in has to finish the job when the sign-in lands there.
 */

const USER_ID = '00000000-0000-0000-0000-000000000001';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const GOOD_CODE = '482913';
const USER = { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'new@testbar.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
/** A session shaped like the real one (the access token is a JWT, which the library checks). */
function session() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, exp, role: 'authenticated' })}.c2lnbmF0dXJl`;
  return { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp };
}

/** Fakes Supabase's sign-in server: the link request and the user lookup. */
async function mockAuth(page: Page, otpRequests: string[] = [], codes: string[] = []) {
  await page.route(`https://${ref}.supabase.co/auth/v1/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/otp')) {
      otpRequests.push((route.request().postDataJSON() as { email: string }).email);
      return route.fulfill({ json: {} });
    }
    if (url.pathname.endsWith('/verify') && route.request().method() === 'POST') {
      const { token, email, type } = route.request().postDataJSON() as { token: string; email: string; type: string };
      codes.push(`${email} ${token} ${type}`);
      if (token !== GOOD_CODE) {
        return route.fulfill({ status: 403, json: { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' } });
      }
      return route.fulfill({ json: { ...session(), user: USER } });
    }
    if (url.pathname.endsWith('/user')) {
      // Saving the manager / bartender choice: the metadata comes back merged in, as the real one does.
      if (route.request().method() === 'PUT') {
        const { data } = route.request().postDataJSON() as { data?: Record<string, unknown> };
        return route.fulfill({ json: { ...USER, user_metadata: { ...USER.user_metadata, ...data } } });
      }
      return route.fulfill({ json: USER });
    }
    return route.fulfill({ status: 400, json: { error: 'unexpected call in test' } });
  });
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await mockVenues(page, [{ ...TEST_VENUE }]);
}

/**
 * Opens the emailed sign-in link, the way an email app does: in a new tab. The venue counts as
 * picked already: arriving signed in otherwise opens The Pass over the calculator (always in a real
 * build, only sometimes with the dev server), and these tests are about what's behind it.
 */
async function openEmailLink(page: Page) {
  await page.addInitScript(() => window.sessionStorage.setItem('shakewise:venue-picked', '1'));
  const { access_token, expires_at } = session();
  await page.goto(`/#access_token=${access_token}&expires_at=${expires_at}&expires_in=3600&refresh_token=r&token_type=bearer&type=magiclink`);
}

async function addBottle(page: Page, name: string, cost: string) {
  await page.getByTestId('add-bottle-open').click();
  await page.getByTestId('add-name').fill(name);
  await page.getByTestId('add-cost').fill(cost);
  await page.getByTestId('add-save').click();
  await expect(page.getByTestId('add-bottle-dialog')).toHaveCount(0);
}

test.describe('Getting an email', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('the "Not saved yet" bar takes an email right there', async ({ page }) => {
    const otp: string[] = [];
    await mockAuth(page, otp);
    await mockPriceItems(page, []);
    await openApp(page);
    await addBottle(page, 'Buffalo Trace', '26.50');

    await page.getByTestId('unsaved-sign-in').click();
    await expect(page.getByTestId('unsaved-email')).toBeFocused();
    await page.getByTestId('unsaved-email').fill('new@testbar.com');
    await page.getByTestId('unsaved-submit').click();

    await expect(page.getByTestId('unsaved-message')).toHaveText(
      'Check new@testbar.com for your sign-in link. Keep this tab open: your bottles are saved as soon as you sign in.',
    );
    expect(otp).toEqual(['new@testbar.com']);
  });

  test('closing the tab with unsaved bottles asks first; with none, it doesn’t', async ({ page }) => {
    await mockAuth(page);
    await mockPriceItems(page, []);
    await openApp(page);
    const wouldAsk = () =>
      page.evaluate(() => {
        const e = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(e);
        return e.defaultPrevented;
      });
    expect(await wouldAsk()).toBe(false);
    await addBottle(page, 'Buffalo Trace', '26.50');
    expect(await wouldAsk()).toBe(true);
  });

  test('opening the link in a new tab saves the bottles from the first tab', async ({ context }) => {
    const rows: Row[] = [];
    const work = await context.newPage();
    await mockAuth(work);
    await mockPriceItems(work, rows);
    await openApp(work);
    await addBottle(work, 'Buffalo Trace', '26.50');
    await addBottle(work, 'Campari', '31');

    const link = await context.newPage();
    await mockAuth(link);
    await mockPriceItems(link, rows);
    await openEmailLink(link);
    await expect(link.getByTestId('account-signed-in')).toContainText('new@testbar.com');

    // The first tab hears about the sign-in, saves its bottles and drops the warning bar.
    await expect(work.getByTestId('account-signed-in')).toBeVisible();
    await expect.poll(() => rows.map((r) => r.name).sort()).toEqual(['Buffalo Trace', 'Campari']);
    await expect(work.getByTestId('unsaved-banner')).toHaveCount(0);
    // ...and the new tab shows them too.
    await expect(link.getByTestId('my-price-list')).toContainText('Campari');
  });
});

test.describe('Signing in with the code (the link opened in another browser)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('typing the emailed code in this tab signs in and saves the bottles here', async ({ page }) => {
    const rows: Row[] = [];
    const codes: string[] = [];
    await mockAuth(page, [], codes);
    await mockPriceItems(page, rows);
    await openApp(page);
    await addBottle(page, 'Buffalo Trace', '26.50');
    await page.getByTestId('unsaved-sign-in').click();
    await page.getByTestId('unsaved-email').fill('new@testbar.com');
    await page.getByTestId('unsaved-submit').click();

    await expect(page.getByTestId('unsaved-code')).toBeVisible();
    await page.getByTestId('unsaved-code').fill('482 913'); // spaces, as people copy them
    await page.getByTestId('unsaved-code-submit').click();

    await expect(page.getByTestId('account-signed-in')).toContainText('new@testbar.com');
    expect(codes).toEqual(['new@testbar.com 482913 email']);
    await expect.poll(() => rows.map((r) => r.name)).toEqual(['Buffalo Trace']);
    await expect(page.getByTestId('unsaved-banner')).toHaveCount(0);
  });

  test('a wrong or expired code says so and lets you try again', async ({ page }) => {
    await mockAuth(page);
    await mockPriceItems(page, []);
    await openApp(page);
    await page.getByTestId('sign-in-open').click();
    await page.getByTestId('sign-in-email').fill('new@testbar.com');
    await page.getByTestId('sign-in-submit').click();

    await page.getByTestId('sign-in-code').fill('111111');
    await page.getByTestId('sign-in-code-submit').click();
    await expect(page.getByTestId('sign-in-code-error')).toHaveText(
      'That code is wrong or has expired. Check the newest email, or send a new link.',
    );

    await page.getByTestId('sign-in-code').fill('12');
    await page.getByTestId('sign-in-code-submit').click();
    await expect(page.getByTestId('sign-in-code-error')).toHaveText('Enter the whole code from the email.');

    await page.getByTestId('sign-in-code').fill('482913');
    await page.getByTestId('sign-in-code-submit').click();
    await expect(page.getByTestId('account-signed-in')).toBeVisible();
  });

  test('signed in from the header with the code: asked once how they use it, then The Pass, and the venue opens from it', async ({ page }) => {
    await mockAuth(page);
    await mockPriceItems(page, []);
    await openApp(page);
    await page.getByTestId('sign-in-open').click();
    await page.getByTestId('sign-in-email').fill('new@testbar.com');
    await page.getByTestId('sign-in-submit').click();
    await page.getByTestId('sign-in-code').fill('482913');
    await page.getByTestId('sign-in-code-submit').click();

    // A first sign-in: manager or bartender?
    await expect(page.getByTestId('role-chooser')).toContainText('How do you use Shakewise?');
    await page.getByTestId('role-manager').click();
    await expect(page.getByTestId('the-pass')).toBeVisible();
    await expect(page.getByTestId('role-current')).toHaveText('Manager view');
    await expect(page.getByTestId('venue-card-name')).toHaveText(['Test Bar']);
    await page.getByTestId('venue-card-open').click();
    await expect(page.getByTestId('venue-name')).toHaveText('Test Bar');
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
  });

  test('Import bottle list, signed out: sign in with the code inside the dialog, then the file picker appears', async ({ page }) => {
    const otp: string[] = [];
    const codes: string[] = [];
    await mockAuth(page, otp, codes);
    await mockPriceItems(page, []);
    await openApp(page);

    await page.getByTestId('import-open').click();
    await page.getByTestId('import-sign-in-email').fill('new@testbar.com');
    await page.getByTestId('import-sign-in-submit').click();
    await expect(page.getByTestId('import-sign-in-message')).toHaveText(
      'Check new@testbar.com for your sign-in link. Enter the code from the email below to carry on here.',
    );
    await page.getByTestId('import-sign-in-code').fill('482913');
    await page.getByTestId('import-sign-in-code-submit').click();

    await expect(page.getByTestId('import-choose')).toBeVisible();
    await expect(page.getByTestId('import-signed-out')).toHaveCount(0);
    await expect(page.getByTestId('account-signed-in')).toContainText('new@testbar.com');
    expect(otp).toEqual(['new@testbar.com']);
    expect(codes).toEqual(['new@testbar.com 482913 email']);
  });

  test('the menu report is sent from this tab after signing in with the code', async ({ page }) => {
    await mockAuth(page);
    await mockPriceItems(page, []);
    const sent: string[] = [];
    await page.route('**/api/report/menu', (route) => {
      sent.push(route.request().headers()['authorization'] ?? '');
      return route.fulfill({ json: { sentTo: 'new@testbar.com' } });
    });
    await openApp(page);
    await page.getByTestId('tab-menu').click();
    await page.getByTestId('menu-report-open').click();
    await page.getByTestId('report-email').fill('new@testbar.com');
    await page.getByTestId('report-submit').click();
    await page.getByTestId('report-code').fill('482913');
    await page.getByTestId('report-code-submit').click();

    await expect(page.getByTestId('report-status')).toHaveText('Your menu report is on its way to new@testbar.com.');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^Bearer /);
  });
});

test.describe('Email me this report', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const reports = async (page: Page) => {
    const sent: { auth: string; lines: { name: string }[] }[] = [];
    await page.route('**/api/report/menu', (route) => {
      sent.push({ auth: route.request().headers()['authorization'] ?? '', lines: route.request().postDataJSON().lines });
      return route.fulfill({ json: { sentTo: 'new@testbar.com' } });
    });
    return sent;
  };

  test('signed out: it asks for an email, and the report is sent once the link is opened', async ({ context }) => {
    const work = await context.newPage();
    await mockAuth(work);
    await mockPriceItems(work, []);
    const sentFromWork = await reports(work);
    await openApp(work);
    await work.getByTestId('tab-menu').click();
    await work.getByTestId('menu-report-open').click();
    await expect(work.getByTestId('report-email')).toBeFocused();
    await work.getByTestId('report-email').fill('new@testbar.com');
    await work.getByTestId('report-submit').click();
    await expect(work.getByTestId('report-message')).toHaveText(
      'Check new@testbar.com for your sign-in link. Your report is sent as soon as you sign in.',
    );

    const link = await context.newPage();
    await mockAuth(link);
    await mockPriceItems(link, []);
    const sentFromLink = await reports(link);
    await openEmailLink(link);

    // Exactly one of the two tabs sends it.
    await expect.poll(() => sentFromWork.length + sentFromLink.length).toBe(1);
    const [sent] = [...sentFromWork, ...sentFromLink];
    expect(sent.auth).toMatch(/^Bearer /);
    expect(sent.lines.map((l) => l.name)).toEqual(['Old Fashioned (example)']);
    const where = sentFromWork.length ? work : link;
    await expect(where.getByTestId('report-status')).toHaveText('Your menu report is on its way to new@testbar.com.');
    await link.waitForTimeout(500);
    expect(sentFromWork.length + sentFromLink.length).toBe(1);
  });

  test('signed in: it goes straight to your address', async ({ page }) => {
    await mockAuth(page);
    await mockPriceItems(page, [{ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, menu_price: 9 }]);
    const sent = await reports(page);
    await page.goto('about:blank');
    await openEmailLink(page);
    await page.locator('[data-hydrated="true"]').waitFor();
    await page.getByTestId('tab-menu').click();
    await page.getByTestId('menu-report-open').click();

    await expect(page.getByTestId('menu-report-status')).toHaveText("Sent to new@testbar.com. Check your inbox, or Spam if it's not there.");
    expect(sent).toHaveLength(1);
    expect(sent[0].lines.map((l) => l.name).sort()).toEqual(['Buffalo Trace', 'Old Fashioned (example)']);
  });

  test('a failed send says why', async ({ page }) => {
    await mockAuth(page);
    await mockPriceItems(page, []);
    await page.route('**/api/report/menu', (route) => route.fulfill({ status: 429, json: { error: "That's 5 reports today, the daily limit. Try again tomorrow." } }));
    await openEmailLink(page);
    await page.locator('[data-hydrated="true"]').waitFor();
    await page.getByTestId('tab-menu').click();
    await page.getByTestId('menu-report-open').click();
    await expect(page.getByTestId('menu-report-status')).toHaveText("That's 5 reports today, the daily limit. Try again tomorrow.");
  });
});

test.describe('Report API safety', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'API checks run once');

  test('emailing a report requires signing in', async ({ request }) => {
    const res = await request.post('/api/report/menu', { data: { lines: [{ name: 'x', cost: 1, menuPrice: 5, target: 0.2 }] } });
    expect([401, 503]).toContain(res.status()); // 503 until the server keys are set
    expect((await res.json()).error).toBeTruthy();
  });
});

test.describe('Signing up from Instagram (its own browser)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US)',
  });

  test('says to type the code, because the email link would open in Safari instead', async ({ page }) => {
    const codes: string[] = [];
    await mockAuth(page, [], codes);
    await mockPriceItems(page, []);
    await openApp(page);
    await skipArrival(page);
    await page.getByTestId('sign-in-open').click();
    await page.getByTestId('sign-in-email').fill('guest@testbar.com');
    await page.getByTestId('sign-in-submit').click();

    await expect(page.getByTestId('sign-in-in-app')).toContainText("You're in Instagram's browser");
    await expect(page.getByTestId('sign-in-code')).toBeFocused();
    await page.getByTestId('sign-in-code').fill(GOOD_CODE);
    await page.getByTestId('sign-in-code-submit').click();
    await expect(page.getByTestId('account-signed-in')).toBeVisible();
  });
});

test('in an ordinary browser there is no in-app note', async ({ page }) => {
  test.skip(!ref, 'Supabase is not configured in .env.local');
  await mockAuth(page);
  await mockPriceItems(page, []);
  await openApp(page);
  await page.getByTestId('sign-in-open').click();
  await page.getByTestId('sign-in-email').fill('guest@testbar.com');
  await page.getByTestId('sign-in-submit').click();
  await expect(page.getByTestId('sign-in-code-form')).toBeVisible();
  await expect(page.getByTestId('sign-in-in-app')).toHaveCount(0);
});
