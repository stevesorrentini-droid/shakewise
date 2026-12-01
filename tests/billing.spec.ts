import { test, expect, type Page } from '@playwright/test';
import { openApp, ref, signInAs } from './helpers';

/**
 * Shakewise Pro, tested without Stripe or a real database:
 * Supabase's subscriptions table and our /api/billing routes are answered by mocks.
 */

const PREVIEW_KEY = 'shakewise.billing-preview';

async function turnOnBillingPreview(page: Page) {
  await page.addInitScript((key) => window.localStorage.setItem(key, '1'), PREVIEW_KEY);
}

/** Fakes the subscriptions table. Change `state.status` to simulate Stripe's webhook. */
async function mockSubscription(page: Page, state: { status: string | null; cancel_at?: string | null }) {
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        state.status
          ? [
              {
                status: state.status,
                cancel_at_period_end: false,
                current_period_end: '2027-01-01T00:00:00Z',
                cancel_at: state.cancel_at ?? null,
              },
            ]
          : [],
      ),
    }),
  );
}

test.describe('Shakewise Pro (signed in)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('during the beta, Pro is free and there is nothing to buy', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await openApp(page);

    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free during the beta');
    await expect(page.getByTestId('upgrade-button')).toHaveCount(0);
  });

  test('a free account can upgrade, and Pro shows after paying', async ({ page }) => {
    const state = { status: null as string | null };
    let authHeader: string | undefined;
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, state);
    await page.route('**/api/billing/checkout', (route) => {
      authHeader = route.request().headers()['authorization'];
      state.status = 'active'; // Stripe's webhook would record the payment
      return route.fulfill({ json: { url: '/?checkout=success' } });
    });
    await openApp(page);

    await page.getByTestId('upgrade-button').click();

    await expect(page.getByTestId('billing-message')).toContainText("You're on Shakewise Pro");
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro');
    expect(authHeader).toBe('Bearer test-access-token');
    await expect(page).not.toHaveURL(/checkout=/);
  });

  test('a Pro account can open billing to change card or cancel', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, { status: 'active' });
    await page.route('**/api/billing/portal', (route) => route.fulfill({ json: { url: '/?from=billing' } }));
    await openApp(page);

    await expect(page.getByTestId('plan-badge')).toHaveText('Pro');
    await page.getByTestId('manage-billing').click();
    await expect(page).toHaveURL(/from=billing/);
  });

  test('a cancelled plan stays Pro and shows when it ends', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, { status: 'active', cancel_at: '2027-01-15T12:00:00Z' });
    await openApp(page);

    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · ends Jan 15, 2027');
    await expect(page.getByTestId('manage-billing')).toBeVisible();
  });

  test('the preview switch is remembered when opened before signing in', async ({ page }) => {
    await mockSubscription(page, { status: null });
    await openApp(page, '/?billing=preview'); // signed out, like opening the link first
    await signInAs(page, 'owner@testbar.com');
    await openApp(page); // the sign-in email link returns without ?billing=preview

    await expect(page.getByTestId('upgrade-button')).toBeVisible();
  });

  test('if the plan cannot be read, a paying customer is never told to upgrade', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (route) =>
      route.fulfill({ status: 400, json: { code: '42703', message: 'column subscriptions.cancel_at does not exist' } }),
    );
    await openApp(page);

    await expect(page.getByTestId('plan-unavailable')).toBeVisible();
    await expect(page.getByTestId('upgrade-button')).toHaveCount(0);
  });

  test('a checkout problem is explained in plain words', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, { status: null });
    await page.route('**/api/billing/checkout', (route) =>
      route.fulfill({ status: 503, json: { error: "Payments aren't set up yet. Shakewise Pro is free during the beta." } }),
    );
    await openApp(page);

    await page.getByTestId('upgrade-button').click();
    await expect(page.getByTestId('billing-message')).toHaveText(
      "Payments aren't set up yet. Shakewise Pro is free during the beta.",
    );
    await expect(page.getByTestId('upgrade-button')).toBeEnabled();
  });

  test('leaving checkout early says nothing was charged', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, { status: null });
    await openApp(page, '/?checkout=cancelled');

    await expect(page.getByTestId('billing-message')).toHaveText("Checkout cancelled. You weren't charged.");
    await expect(page.getByTestId('upgrade-button')).toBeVisible();
  });
});

test.describe('Payment API safety', () => {
  // These call the real server routes; one browser is enough.
  test.skip(({ browserName }) => browserName !== 'chromium', 'API checks run once');

  test('checkout refuses requests that are not signed in', async ({ request }) => {
    const res = await request.post('/api/billing/checkout');
    expect([401, 503]).toContain(res.status()); // 503 until Stripe keys are added
    expect((await res.json()).error).toBeTruthy();
  });

  test('billing page refuses requests that are not signed in', async ({ request }) => {
    const res = await request.post('/api/billing/portal', { headers: { Authorization: 'Bearer not-a-real-token' } });
    expect([401, 503]).toContain(res.status());
  });

  test('webhook rejects messages that are not signed by Stripe', async ({ request }) => {
    const res = await request.post('/api/stripe/webhook', {
      data: { type: 'customer.subscription.updated', data: { object: { id: 'sub_fake' } } },
      headers: { 'stripe-signature': 't=1,v1=forged' },
    });
    expect([400, 503]).toContain(res.status());
  });
});
