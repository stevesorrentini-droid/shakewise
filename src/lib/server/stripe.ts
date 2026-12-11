import Stripe from 'stripe';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Server-only helpers for payments. Only route handlers in src/app/api import this file,
 * so the secret keys below never reach the browser.
 *
 * Secret (Vercel: mark Sensitive; never NEXT_PUBLIC_):
 *   STRIPE_SECRET_KEY      sk_test_... while testing, sk_live_... only when charging for real
 *   STRIPE_WEBHOOK_SECRET  whsec_...   from the Stripe webhook endpoint
 *   SUPABASE_SECRET_KEY    sb_secret_... lets the webhook record who is on Pro
 * Not secret:
 *   STRIPE_PRICE_ID        price_...   the Shakewise Pro $29/month price
 */

let stripe: Stripe | null = null;
let admin: SupabaseClient | null = null;

export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  stripe ??= new Stripe(key);
  return stripe;
}

/** Supabase with the secret key: can write the subscriptions table. Never use it for user input queries without a user check. */
export function getAdminDb(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  admin ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

/** The signed-in user who sent this request, checked with Supabase. Null if missing or invalid. */
export async function userFromRequest(
  req: Request,
  db: SupabaseClient,
): Promise<{ id: string; email: string | null } | null> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}

/** Where Stripe sends people back to. NEXT_PUBLIC_SITE_URL wins when set. */
export function siteOrigin(req: Request): string {
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') ?? new URL(req.url).origin;
}

export const NOT_SET_UP = "Payments aren't set up yet. Shakewise Pro is free during the beta.";

export function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

/**
 * Stripe says the saved customer doesn't exist: it was made in a different Stripe mode or sandbox
 * (early test data), or deleted. Checkout then starts with a fresh customer instead of failing.
 */
export function isMissingCustomer(err: unknown): boolean {
  const e = err as { code?: unknown; param?: unknown; raw?: { code?: unknown; param?: unknown } } | null;
  const code = e?.code ?? e?.raw?.code;
  const param = e?.param ?? e?.raw?.param;
  return code === 'resource_missing' && param === 'customer';
}

/**
 * Supabase as the person who sent this request (their sign-in token, the publishable key): the
 * database's own row rules decide what it can see, exactly as in the browser. Used to read a
 * venue's recipes and counts on the server; the secret key isn't allowed to read those tables.
 */
export function userDb(req: Request): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!url || !key || !token) return null;
  return createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
}
