import { test, expect, type Page } from '@playwright/test';
import { TEST_VENUE, openApp, ref, signInAs } from './helpers';

/**
 * Shakewise Pro, tested without Stripe or a real database:
 * Supabase's subscriptions table and our /api/billing routes are answered by mocks.
 */

const PREVIEW_KEY = 'shakewise.billing-preview';

async function turnOnBillingPreview(page: Page) {
  await page.addInitScript((key) => window.localStorage.setItem(key, '1'), PREVIEW_KEY);
}

/** Fakes the subscriptions table. Change `state.status` to simulate Stripe's webhook. */
async function mockSubscription(
  page: Page,
  state: { status: string | null; cancel_at?: string | null; current_period_end?: string; product?: string | null },
) {
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        state.status
          ? [
              {
                venue_id: TEST_VENUE.id,
                status: state.status,
                cancel_at_period_end: false,
                current_period_end: state.current_period_end ?? '2027-01-01T00:00:00Z',
                cancel_at: state.cancel_at ?? null,
                product: state.product ?? null,
              },
            ]
          : [],
      ),
    }),
  );
}

test.describe('Shakewise Pro (signed in)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('during the beta, Pro is free, and buying early is behind Start Pro now', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockSubscription(page, { status: null });
    await openApp(page);

    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free during the beta, until Dec 14');
    await expect(page.getByTestId('upgrade-button')).toHaveCount(0);
    await expect(page.getByTestId('start-pro')).toBeVisible();
  });

  test('after the beta, a beta pass gives Pro free until its date, and the plans are still there to start early', async ({ page }) => {
    await turnOnBillingPreview(page);
    await signInAs(page, 'owner@testbar.com');
    await mockSubscription(page, { status: null });
    // A pass that hasn't run out yet (a fixed past date would fail once that day came).
    await page.route(`https://${ref}.supabase.co/rest/v1/pro_codes**`, (r) => r.fulfill({ json: [{ pro_until: '2099-01-01T17:00:00Z' }] }));
    await openApp(page);

    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free until Jan 1, 2099');
    await page.getByTestId('start-pro').click();
    await expect(page.getByTestId('start-pro-panel')).toContainText('Your Pro is free until Jan 1, 2099. Start your plan now to keep it after that.');
    await expect(page.getByTestId('upgrade-button')).toContainText('Start 30-day free trial');
    await expect(page.getByTestId('upgrade-bundle')).toBeVisible();
  });

  test('during the beta anyone can start Shakewise Pro or both apps early, with the trial', async ({ page }) => {
    const sent: unknown[] = [];
    await signInAs(page, 'owner@testbar.com');
    await mockSubscription(page, { status: null });
    await page.route('**/api/billing/checkout', (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { url: '/?checkout=cancelled' } });
    });
    await openApp(page);

    await page.getByTestId('start-pro').click();
    const panel = page.getByTestId('start-pro-panel');
    await expect(panel).toContainText('Pro is free for everyone until Dec 14. Start your plan now to keep it after that.');
    await expect(panel.getByTestId('upgrade-button')).toHaveText('Start 30-day free trial · then $29/month per venue');
    await expect(panel.getByTestId('upgrade-bundle')).toContainText('Shakewise + Searwise Pro · free for 30 days, then $69/month per venue');
    await expect(panel.getByTestId('trial-note')).toBeVisible();
    await panel.getByTestId('upgrade-bundle').click();
    await expect.poll(() => sent).toEqual([{ product: 'bundle' }]);
  });

  test('during the beta, a plan already paid for shows as Pro with Manage billing', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockSubscription(page, { status: 'trialing', current_period_end: '2027-01-10T12:00:00Z' });
    await openApp(page);

    await expect(page.getByTestId('plan-badge')).toContainText('Pro · free trial until');
    await expect(page.getByTestId('manage-billing')).toBeVisible();
    await expect(page.getByTestId('start-pro')).toHaveCount(0);
  });

  test('a new account starts the 30-day free trial, and Pro shows with the trial end date', async ({ page }) => {
    const state = { status: null as string | null, current_period_end: '2027-01-01T12:00:00Z' };
    let authHeader: string | undefined;
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, state);
    await page.route('**/api/billing/checkout', (route) => {
      authHeader = route.request().headers()['authorization'];
      state.status = 'trialing'; // Stripe's webhook records the trial once the card is in
      return route.fulfill({ json: { url: '/?checkout=success' } });
    });
    await openApp(page);

    await expect(page.getByTestId('upgrade-button')).toHaveText('Start 30-day free trial · then $29/month per venue');
    await expect(page.getByTestId('trial-note')).toContainText("won't be charged for 30 days");
    // Starting Pro means agreeing to the terms, linked right under the button.
    await expect(page.getByTestId('terms-note').first()).toContainText('By starting Pro you agree to the Terms');
    await expect(page.getByTestId('terms-note').first().getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    await page.getByTestId('upgrade-button').click();

    await expect(page.getByTestId('billing-message')).toContainText('Your free trial has started');
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free trial until Jan 1, 2027');
    await expect(page.getByTestId('manage-billing')).toBeVisible();
    expect(authHeader).toBe('Bearer test-access-token');
    await expect(page).not.toHaveURL(/checkout=/);
  });

  test('an account that had Pro before gets no second trial', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, { status: 'canceled' });
    await openApp(page);

    await expect(page.getByTestId('upgrade-button')).toHaveText('Upgrade to Pro · $29/month per venue');
    await expect(page.getByTestId('trial-note')).toHaveCount(0);
  });

  test('a trial that was cancelled shows the day it ends', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, { status: 'trialing', cancel_at: '2027-01-15T12:00:00Z' });
    await openApp(page);

    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · ends Jan 15, 2027');
  });

  test('a paid Pro account (after the trial) shows plain Pro', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    await mockSubscription(page, { status: 'active' });
    await openApp(page, '/?checkout=success');

    await expect(page.getByTestId('billing-message')).toContainText("You're on Shakewise Pro");
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro');
  });

  test('a Searwise-only plan (the kitchen app) is not Shakewise Pro; both apps is', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await turnOnBillingPreview(page);
    const state = { status: 'active', product: 'searwise' as string | null };
    await mockSubscription(page, state);
    await openApp(page);
    // Had a subscription (for Searwise), so no second free trial.
    await expect(page.getByTestId('upgrade-button')).toHaveText('Upgrade to Pro · $29/month per venue');
    state.product = 'bundle';
    await page.reload();
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro');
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
