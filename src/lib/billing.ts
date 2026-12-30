/**
 * Shakewise Pro billing rules, shared by the browser and the server.
 * Pure functions only: no Stripe or Supabase code (Stripe types only), so they're easy to unit-test.
 */

import type Stripe from 'stripe';

export const PRO_PRICE_LABEL = '$29/month per venue';
/** What Pro adds, for the pricing cards and table, in the words the Terms use (keep the two in step). */
export const PRO_FEATURES = [
  'Inventory counts by voice, with pars and order lists',
  'Sales reports from your POS, and variance: what was poured against what sold',
  'Bottle-list import from Excel, CSV or a photo',
  'Price alerts when an invoice price jumps',
  'Exports and spec sheets',
];

/** The monthly number alone, for price tags ("$29"). */
export const PRO_PRICE = PRO_PRICE_LABEL.split('/')[0];
/** Shakewise Pro and Searwise Pro together, on one plan. */
export const BUNDLE_PRICE_LABEL = '$69/month per venue';

/** Days of Pro free before the first charge. A card is taken at the start; cancel anytime before. */
export const PRO_TRIAL_DAYS = 30;

/** The free beta ends, and billing starts, at midnight Eastern on December 14, 2026 (moved up from January 1). */
export const BETA_ENDS_AT = '2026-12-14T05:00:00Z';
/** How the end of the beta is written for people. */
export const BETA_ENDS_LABEL = 'December 14, 2026';
export const BETA_ENDS_SHORT = 'Dec 14';
/** Accounts from the beta were promised Pro free until January 1, so each has a pass (a Pro code row) to then. */
export const BETA_PASS_UNTIL_LABEL = 'January 1, 2027';

/**
 * The free trial is for accounts that have never had a subscription (any status, even one that
 * was cancelled), so it can't be taken twice. Unknown (the check failed) counts as no trial.
 */
export function trialEligible(subscription: { status?: string | null } | null | undefined, checked = true): boolean {
  return checked && !subscription;
}

/** Said under a trial button, so nobody is surprised by the card step or the first charge. */
export const TRIAL_NOTE = `Card needed to start. You won't be charged for ${PRO_TRIAL_DAYS} days, and you can cancel anytime before then.`;

/** How signed-out messages describe Pro's price: free in the beta, a free trial once billing is on. */
export function proFreeText(billingOn: boolean): string {
  return billingOn ? `free for ${PRO_TRIAL_DAYS} days` : 'free during the beta';
}

/** What an Upgrade button says. */
export function upgradeLabel(eligible: boolean): string {
  return eligible ? `Start ${PRO_TRIAL_DAYS}-day free trial` : 'Upgrade to Pro';
}

/** The trial's last day, while on one: Stripe's first billing date is the trial's end. */
export function trialEndsAt(sub: { status?: string | null; current_period_end?: string | null }): string | null {
  return sub.status === 'trialing' ? (sub.current_period_end ?? null) : null;
}

/**
 * What a Stripe Checkout for Pro asks for. With a trial, the card is still taken up front
 * (payment_method_collection "always"), and if it's somehow missing when the trial ends the
 * subscription cancels rather than running on unpaid.
 */
export function checkoutParams(o: {
  priceId: string;
  userId: string;
  /** Pro is per venue: the subscription is for this one. */
  venueId: string;
  email: string | null | undefined;
  existingCustomerId: string | null | undefined;
  hadSubscription: boolean;
  origin: string;
  /** 'bundle': Shakewise and Searwise Pro on one plan. Default: Shakewise alone. */
  product?: 'shakewise' | 'bundle';
}): Stripe.Checkout.SessionCreateParams {
  const trial = !o.hadSubscription;
  const product = o.product ?? 'shakewise';
  const name = product === 'bundle' ? 'Shakewise and Searwise Pro' : 'Shakewise Pro';
  return {
    mode: 'subscription' as const,
    line_items: [{ price: o.priceId, quantity: 1 }],
    client_reference_id: o.userId,
    ...(o.existingCustomerId ? { customer: o.existingCustomerId } : o.email ? { customer_email: o.email } : {}),
    payment_method_collection: 'always' as const,
    subscription_data: {
      // product: which app it's for. Searwise sells from the same Stripe account and this webhook records both.
      metadata: { user_id: o.userId, venue_id: o.venueId, product },
      ...(trial
        ? { trial_period_days: PRO_TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' as const } } }
        : {}),
    },
    allow_promotion_codes: true,
    // Shown above the pay button, so the terms are in front of everyone who starts Pro.
    custom_text: { submit: { message: `By starting ${name} you agree to the Terms at ${o.origin}/terms. Cancel anytime with Manage billing.` } },
    success_url: `${o.origin}/?checkout=success`,
    cancel_url: `${o.origin}/?checkout=cancelled`,
  };
}

/**
 * While this is false, everyone who signs in gets every feature free ("beta").
 * Turn payments on for everyone with NEXT_PUBLIC_BILLING_ENABLED=true in Vercel.
 * To try the upgrade flow yourself before that, open the site with ?billing=preview
 * (and ?billing=off to switch the preview back off). Only your browser sees it.
 */
export const BILLING_PREVIEW_KEY = 'shakewise.billing-preview';

export type Plan = 'beta' | 'free' | 'pro';

/** Stripe statuses that keep Pro features on. past_due = card failed, Stripe is retrying. */
const PRO_STATUSES = new Set(['active', 'trialing', 'past_due']);

/**
 * Searwise (the kitchen app) shares this Stripe account and subscriptions table. Each subscription
 * says which app it's for in its metadata: 'shakewise', 'searwise', or 'bundle' (both). Rows from
 * before Searwise have none and are Shakewise.
 */
export type Product = 'shakewise' | 'searwise' | 'bundle';
const PRODUCTS: readonly string[] = ['shakewise', 'searwise', 'bundle'];

export function productOf(row: { product?: string | null }): Product {
  return row.product === 'searwise' || row.product === 'bundle' ? row.product : 'shakewise';
}

/** Does this subscription row cover Shakewise? Everything except a Searwise-only plan. */
export function coversShakewise(row: { product?: string | null }): boolean {
  return productOf(row) !== 'searwise';
}

export function isProStatus(status: string | null | undefined): boolean {
  return !!status && PRO_STATUSES.has(status);
}

export function planFor(billingOn: boolean, status: string | null | undefined): Plan {
  if (!billingOn) return 'beta';
  return isProStatus(status) ? 'pro' : 'free';
}

/**
 * When billing switches on by itself: NEXT_PUBLIC_BILLING_STARTS (an ISO time, e.g. BETA_ENDS_AT).
 * Set it in Vercel only once live Stripe keys are in, so it can't switch on half set up.
 */
export function billingStartsAt(value = process.env.NEXT_PUBLIC_BILLING_STARTS): number | null {
  if (!value) return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : at;
}

/** Is billing on for everyone? The on switch, or the start time has passed. Used by the browser and the server. */
export function billingLive(now = Date.now(), env = { enabled: process.env.NEXT_PUBLIC_BILLING_ENABLED, starts: process.env.NEXT_PUBLIC_BILLING_STARTS }): boolean {
  if (env.enabled === 'true') return true;
  const at = billingStartsAt(env.starts);
  return at !== null && now >= at;
}

/** Is billing switched on in this browser? Billing for everyone, then the preview switch. */
export function billingTurnedOn(): boolean {
  if (billingLive()) return true;
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(BILLING_PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
}

/** Applies ?billing=preview / ?billing=off from the address bar, if present. */
export function applyBillingPreviewParam(search: string): void {
  const value = new URLSearchParams(search).get('billing');
  try {
    if (value === 'preview') window.localStorage.setItem(BILLING_PREVIEW_KEY, '1');
    if (value === 'off') window.localStorage.removeItem(BILLING_PREVIEW_KEY);
  } catch {
    // Storage blocked (private mode on some browsers): the preview just stays off.
  }
}

/** The parts of a Stripe subscription Shakewise stores. Matches Stripe.Subscription's shape. */
export interface SubscriptionLike {
  id: string;
  status: string;
  customer: string | { id: string };
  cancel_at_period_end: boolean;
  /** When a cancelled plan stops (Unix seconds). Stripe's billing page sets this instead of cancel_at_period_end. */
  cancel_at?: number | null;
  metadata?: Record<string, string> | null;
  items: { data: Array<{ current_period_end?: number | null; price?: { id: string } | null }> };
}

/** One row of the subscriptions table (supabase/004_subscriptions.sql, venue_id from 014_venues.sql). */
export interface SubscriptionRow {
  user_id: string;
  /** Left out when Stripe doesn't say (a subscription from before venues): the saved venue stays. */
  venue_id?: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  status: string;
  price_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  cancel_at: string | null;
  /** Which app (from Stripe's metadata). Left out when Stripe doesn't say: the saved one stays. */
  product?: Product;
}

export function customerIdOf(sub: Pick<SubscriptionLike, 'customer'>): string {
  return typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
}

export function subscriptionRowFrom(sub: SubscriptionLike, userId: string): SubscriptionRow {
  // Stripe keeps the billing period on each item; Shakewise Pro has one item.
  const item = sub.items.data[0];
  const periodEnd = item?.current_period_end;
  const venueId = sub.metadata?.venue_id;
  const product = sub.metadata?.product;
  return {
    user_id: userId,
    ...(venueId ? { venue_id: venueId } : {}),
    stripe_customer_id: customerIdOf(sub),
    stripe_subscription_id: sub.id,
    status: sub.status,
    price_id: item?.price?.id ?? null,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    cancel_at_period_end: sub.cancel_at_period_end,
    cancel_at: sub.cancel_at ? new Date(sub.cancel_at * 1000).toISOString() : null,
    ...(product && PRODUCTS.includes(product) ? { product: product as Product } : {}),
  };
}

/**
 * When a cancelled plan stops, or null if it renews. Stripe marks a cancellation two ways:
 * a cancel_at date (its billing page) or cancel_at_period_end (older API / dashboard).
 */
export function planEndsAt(sub: {
  cancel_at?: string | null;
  cancel_at_period_end?: boolean;
  current_period_end?: string | null;
}): string | null {
  if (sub.cancel_at) return sub.cancel_at;
  if (sub.cancel_at_period_end) return sub.current_period_end ?? null;
  return null;
}

/** What Stripe tells us, through the webhook, that changes someone's plan. */
export const HANDLED_EVENTS = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
] as const;

export interface WebhookDeps {
  /** Fetches the latest copy from Stripe (events can arrive out of order). */
  retrieveSubscription: (id: string) => Promise<SubscriptionLike>;
  saveSubscription: (row: SubscriptionRow) => Promise<void>;
  findUserByCustomer: (customerId: string) => Promise<string | null>;
}

interface CheckoutSessionLike {
  mode?: string;
  client_reference_id?: string | null;
  subscription?: string | { id: string } | null;
}

/**
 * Turns one Stripe webhook event into a saved subscription row.
 * Returns 'ignored' for events that don't change a plan.
 */
export async function handleStripeEvent(
  event: { type: string; data: { object: unknown } },
  deps: WebhookDeps,
): Promise<'saved' | 'ignored'> {
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as CheckoutSessionLike;
    if (session.mode !== 'subscription' || !session.subscription || !session.client_reference_id) return 'ignored';
    const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription.id;
    const sub = await deps.retrieveSubscription(subId);
    await deps.saveSubscription(subscriptionRowFrom(sub, session.client_reference_id));
    return 'saved';
  }

  if ((HANDLED_EVENTS as readonly string[]).includes(event.type)) {
    const fromEvent = event.data.object as SubscriptionLike;
    const sub = await deps.retrieveSubscription(fromEvent.id);
    const userId = sub.metadata?.user_id || (await deps.findUserByCustomer(customerIdOf(sub)));
    if (!userId) return 'ignored';
    await deps.saveSubscription(subscriptionRowFrom(sub, userId));
    return 'saved';
  }

  return 'ignored';
}
