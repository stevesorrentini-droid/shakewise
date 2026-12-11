import { test, expect } from '@playwright/test';
import Stripe from 'stripe';
import {
  checkoutParams,
  coversShakewise,
  productOf,
  handleStripeEvent,
  PRO_TRIAL_DAYS,
  proFreeText,
  trialEligible,
  trialEndsAt,
  upgradeLabel,
  isProStatus,
  planEndsAt,
  planFor,
  subscriptionRowFrom,
  type SubscriptionLike,
  type SubscriptionRow,
  type WebhookDeps,
} from '../../src/lib/billing';

const USER = '00000000-0000-0000-0000-000000000001';
const PERIOD_END = 1_798_761_600; // 2027-01-01T00:00:00Z

function sub(overrides: Partial<SubscriptionLike> = {}): SubscriptionLike {
  return {
    id: 'sub_123',
    status: 'active',
    customer: 'cus_123',
    cancel_at_period_end: false,
    metadata: { user_id: USER },
    items: { data: [{ current_period_end: PERIOD_END, price: { id: 'price_pro' } }] },
    ...overrides,
  };
}

/** A fake Stripe + database for the webhook handler. */
function fakes(stripeCopy: SubscriptionLike, customers: Record<string, string> = {}) {
  const saved: SubscriptionRow[] = [];
  const fetched: string[] = [];
  const deps: WebhookDeps = {
    retrieveSubscription: async (id) => {
      fetched.push(id);
      return stripeCopy;
    },
    saveSubscription: async (row) => {
      saved.push(row);
    },
    findUserByCustomer: async (c) => customers[c] ?? null,
  };
  return { deps, saved, fetched };
}

test.describe('Plan rules', () => {
  test('active, trialing and past-due subscriptions keep Pro on', () => {
    for (const s of ['active', 'trialing', 'past_due']) expect(isProStatus(s)).toBe(true);
    for (const s of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused', null, undefined, '']) {
      expect(isProStatus(s)).toBe(false);
    }
  });

  test('during the beta everyone is on the beta plan, paid or not', () => {
    expect(planFor(false, null)).toBe('beta');
    expect(planFor(false, 'active')).toBe('beta');
    expect(planFor(true, 'active')).toBe('pro');
    expect(planFor(true, 'canceled')).toBe('free');
    expect(planFor(true, null)).toBe('free');
  });

  test('a subscription made for a venue is saved against it; one from before venues keeps its saved venue', () => {
    expect(subscriptionRowFrom(sub({ metadata: { user_id: USER, venue_id: 'venue-2' } }), USER).venue_id).toBe('venue-2');
    expect(subscriptionRowFrom(sub(), USER)).not.toHaveProperty('venue_id');
  });

  test('a Stripe subscription becomes a database row', () => {
    expect(subscriptionRowFrom(sub(), USER)).toEqual({
      user_id: USER,
      stripe_customer_id: 'cus_123',
      stripe_subscription_id: 'sub_123',
      status: 'active',
      price_id: 'price_pro',
      current_period_end: '2027-01-01T00:00:00.000Z',
      cancel_at_period_end: false,
      cancel_at: null,
    });
  });

  test('customer can arrive as an id or an object; missing period is stored as empty', () => {
    const row = subscriptionRowFrom(sub({ customer: { id: 'cus_obj' }, items: { data: [] } }), USER);
    expect(row.stripe_customer_id).toBe('cus_obj');
    expect(row.current_period_end).toBeNull();
    expect(row.price_id).toBeNull();
  });
});

test.describe('When a cancelled plan ends', () => {
  test("Stripe's billing page cancellation (a cancel_at date) is stored and shown", () => {
    const row = subscriptionRowFrom(sub({ cancel_at: PERIOD_END, cancel_at_period_end: false }), USER);
    expect(row.cancel_at).toBe('2027-01-01T00:00:00.000Z');
    expect(planEndsAt(row)).toBe('2027-01-01T00:00:00.000Z');
    expect(isProStatus(row.status)).toBe(true); // still Pro until then
  });

  test('the older cancel-at-period-end switch ends at the period end', () => {
    expect(
      planEndsAt({ cancel_at: null, cancel_at_period_end: true, current_period_end: '2027-02-01T00:00:00.000Z' }),
    ).toBe('2027-02-01T00:00:00.000Z');
  });

  test('a plan that renews has no end date', () => {
    expect(planEndsAt(subscriptionRowFrom(sub(), USER))).toBeNull();
    expect(planEndsAt({})).toBeNull();
  });
});

test.describe('Stripe webhook', () => {
  test('finished checkout saves Pro for the user who paid', async () => {
    const { deps, saved, fetched } = fakes(sub());
    const result = await handleStripeEvent(
      {
        type: 'checkout.session.completed',
        data: { object: { mode: 'subscription', client_reference_id: USER, subscription: 'sub_123' } },
      },
      deps,
    );
    expect(result).toBe('saved');
    expect(fetched).toEqual(['sub_123']);
    expect(saved[0]).toMatchObject({ user_id: USER, status: 'active' });
  });

  test('checkout without a subscription or a user is ignored', async () => {
    const { deps, saved } = fakes(sub());
    const one = await handleStripeEvent(
      { type: 'checkout.session.completed', data: { object: { mode: 'payment', client_reference_id: USER } } },
      deps,
    );
    const two = await handleStripeEvent(
      { type: 'checkout.session.completed', data: { object: { mode: 'subscription', subscription: 'sub_123' } } },
      deps,
    );
    expect([one, two]).toEqual(['ignored', 'ignored']);
    expect(saved).toHaveLength(0);
  });

  test('updates use the latest copy from Stripe, not the event (events can arrive out of order)', async () => {
    const { deps, saved } = fakes(sub({ status: 'canceled', cancel_at_period_end: true }));
    await handleStripeEvent(
      { type: 'customer.subscription.updated', data: { object: sub({ status: 'active' }) } },
      deps,
    );
    expect(saved[0]).toMatchObject({ status: 'canceled', cancel_at_period_end: true });
  });

  test('cancelled subscription turns Pro off', async () => {
    const { deps, saved } = fakes(sub({ status: 'canceled' }));
    await handleStripeEvent({ type: 'customer.subscription.deleted', data: { object: sub() } }, deps);
    expect(saved[0].status).toBe('canceled');
    expect(isProStatus(saved[0].status)).toBe(false);
  });

  test('finds the user by Stripe customer when the subscription has no user id', async () => {
    const { deps, saved } = fakes(sub({ metadata: {} }), { cus_123: USER });
    await handleStripeEvent({ type: 'customer.subscription.updated', data: { object: sub() } }, deps);
    expect(saved[0].user_id).toBe(USER);
  });

  test('unknown customers and unrelated events are ignored', async () => {
    const { deps, saved } = fakes(sub({ metadata: null }));
    expect(await handleStripeEvent({ type: 'customer.subscription.updated', data: { object: sub() } }, deps)).toBe(
      'ignored',
    );
    expect(await handleStripeEvent({ type: 'invoice.paid', data: { object: {} } }, deps)).toBe('ignored');
    expect(saved).toHaveLength(0);
  });

  test('only messages signed by Stripe are accepted', () => {
    const stripe = new Stripe('sk_test_unit');
    const secret = 'whsec_unit_test_secret';
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'invoice.paid', data: { object: {} } });
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret });

    expect(stripe.webhooks.constructEvent(payload, header, secret).id).toBe('evt_1');
    const tampered = payload.replace('invoice.paid', 'customer.subscription.updated');
    expect(() => stripe.webhooks.constructEvent(tampered, header, secret)).toThrow();
    expect(() => stripe.webhooks.constructEvent(payload, header, 'whsec_wrong')).toThrow();
  });
});

test.describe('Free trial', () => {
  const base = {
    priceId: 'price_test',
    userId: USER,
    venueId: 'venue-1',
    email: 'owner@testbar.com',
    existingCustomerId: null,
    origin: 'https://www.shakewise.app',
  };

  test('is 30 days', () => {
    expect(PRO_TRIAL_DAYS).toBe(30);
  });

  test('a first checkout gets the trial, with the card taken up front', () => {
    const p = checkoutParams({ ...base, hadSubscription: false });
    expect(p.subscription_data?.trial_period_days).toBe(30);
    expect(p.payment_method_collection).toBe('always');
    expect(p.subscription_data?.trial_settings?.end_behavior?.missing_payment_method).toBe('cancel');
    expect(p.subscription_data?.metadata?.user_id).toBe(USER);
    // Pro is per venue: the webhook saves it against this one.
    expect(p.subscription_data?.metadata?.venue_id).toBe('venue-1');
    // Searwise sells from the same Stripe account: the webhook records which app this is for.
    expect(p.subscription_data?.metadata?.product).toBe('shakewise');
    expect(p.customer_email).toBe('owner@testbar.com');
    expect(p.line_items).toEqual([{ price: 'price_test', quantity: 1 }]);
    expect(p.success_url).toBe('https://www.shakewise.app/?checkout=success');
    // The terms are on the payment page, right above the button.
    const submit = p.custom_text?.submit;
    expect(submit && submit.message).toContain('https://www.shakewise.app/terms');
  });

  test('both apps on one plan is recorded as the bundle, with the trial', () => {
    const p = checkoutParams({ ...base, priceId: 'price_bundle', hadSubscription: false, product: 'bundle' });
    expect(p.line_items).toEqual([{ price: 'price_bundle', quantity: 1 }]);
    expect(p.subscription_data?.metadata?.product).toBe('bundle');
    expect(p.subscription_data?.trial_period_days).toBe(30);
    const submit = p.custom_text?.submit;
    expect(submit && submit.message).toContain('Shakewise and Searwise Pro');
  });

  test('anyone who had a subscription before pays from day one', () => {
    const p = checkoutParams({ ...base, existingCustomerId: 'cus_1', hadSubscription: true });
    expect(p.subscription_data).not.toHaveProperty('trial_period_days');
    expect(p.subscription_data).not.toHaveProperty('trial_settings');
    expect(p.customer).toBe('cus_1');
    expect(p).not.toHaveProperty('customer_email');
  });

  test('only accounts that never had a subscription can start one', () => {
    expect(trialEligible(null)).toBe(true);
    expect(trialEligible(undefined)).toBe(true);
    expect(trialEligible({ status: 'canceled' })).toBe(false);
    expect(trialEligible({ status: 'trialing' })).toBe(false);
    expect(trialEligible(null, false)).toBe(false); // the plan check failed: don't promise a trial
  });

  test('signed-out messages promise the trial once billing is on', () => {
    expect(proFreeText(false)).toBe('free during the beta');
    expect(proFreeText(true)).toBe('free for 30 days');
  });

  test('buttons say what happens', () => {
    expect(upgradeLabel(true)).toBe('Start 30-day free trial');
    expect(upgradeLabel(false)).toBe('Upgrade to Pro');
  });

  test('the trial end date is shown only while on the trial', () => {
    expect(trialEndsAt({ status: 'trialing', current_period_end: '2027-01-01T12:00:00Z' })).toBe('2027-01-01T12:00:00Z');
    expect(trialEndsAt({ status: 'active', current_period_end: '2027-01-01T12:00:00Z' })).toBeNull();
  });
});

test.describe('Shakewise and Searwise share subscriptions', () => {
  test('which app a subscription is for', () => {
    expect(productOf({ product: null })).toBe('shakewise');
    expect(productOf({})).toBe('shakewise');
    expect(productOf({ product: 'searwise' })).toBe('searwise');
    expect(productOf({ product: 'bundle' })).toBe('bundle');
    expect(coversShakewise({ product: null })).toBe(true);
    expect(coversShakewise({ product: 'bundle' })).toBe(true);
    expect(coversShakewise({ product: 'searwise' })).toBe(false);
  });

  test('the webhook saves the product from Stripe, and only a real one', () => {
    expect(subscriptionRowFrom(sub({ metadata: { user_id: USER, product: 'bundle' } }), USER).product).toBe('bundle');
    expect(subscriptionRowFrom(sub({ metadata: { user_id: USER, product: 'searwise' } }), USER).product).toBe('searwise');
    // Not said (or nonsense): left out, so the saved product stays.
    expect(subscriptionRowFrom(sub(), USER)).not.toHaveProperty('product');
    expect(subscriptionRowFrom(sub({ metadata: { user_id: USER, product: 'cocktails' } }), USER)).not.toHaveProperty('product');
  });
});
