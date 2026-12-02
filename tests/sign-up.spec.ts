import { test, expect, type Page } from '@playwright/test';
import { mockPriceItems, openApp, ref, type Row } from './helpers';

/**
 * Turning visitors into accounts: the email box in the "Not saved yet" bar, the warning before
 * closing the tab, and "Email me this report". The sign-in link usually opens in a new tab, so
 * the tab the work was done in has to finish the job when the sign-in lands there.
 */

const USER_ID = '00000000-0000-0000-0000-000000000001';
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** Fakes Supabase's sign-in server: the link request and the user lookup. */
async function mockAuth(page: Page, otpRequests: string[] = []) {
  await page.route(`https://${ref}.supabase.co/auth/v1/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/otp')) {
      otpRequests.push((route.request().postDataJSON() as { email: string }).email);
      return route.fulfill({ json: {} });
    }
    if (url.pathname.endsWith('/user')) {
      return route.fulfill({ json: { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'new@testbar.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
    }
    return route.fulfill({ status: 400, json: { error: 'unexpected call in test' } });
  });
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
}

/** Opens the emailed sign-in link, the way an email app does: in a new tab. */
async function openEmailLink(page: Page) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, exp, role: 'authenticated' })}.c2lnbmF0dXJl`;
  await page.goto(`/#access_token=${token}&expires_at=${exp}&expires_in=3600&refresh_token=r&token_type=bearer&type=magiclink`);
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
      'Check new@testbar.com for your sign-in link. Keep this tab open: your bottles move into your account when you open the link.',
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
      'Check new@testbar.com for your sign-in link. Open it on this device and your report follows.',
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

    await expect(page.getByTestId('menu-report-status')).toHaveText('Sent to new@testbar.com. Check your inbox.');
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
