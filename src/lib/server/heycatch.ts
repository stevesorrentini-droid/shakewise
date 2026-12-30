import { analytics } from '@heycatch/sdk/server';

/**
 * HeyCatch on the server: business events the browser can't vouch for (a new account, a paid
 * plan), sent from the route that knows. The key is publishable. Sends never throw; this also
 * caps the wait, so a slow analytics call can't hold up a sign-up or a Stripe webhook.
 */
analytics.init({ projectKey: 'hck_pk_4rp3eZzak_f7OwP0k5FOYUP7tiTvRnPQ' });

const WAIT_MS = 2500;

async function capped(send: Promise<void>): Promise<void> {
  await Promise.race([send.catch(() => {}), new Promise<void>((done) => setTimeout(done, WAIT_MS))]);
}

/** A business event for one user, joined to their live session when `request` is theirs. */
export function heycatchEvent(
  event: string,
  userId: string,
  properties?: Record<string, string | number | boolean | null>,
  request?: Request,
): Promise<void> {
  return capped(analytics.trackEvent(event, properties, request ? { userId, request } : { userId }));
}

/** Person properties for one user (the dashboard reads email, name, plan and signup_date). */
export function heycatchIdentify(userId: string, properties: Record<string, string | number | boolean | null>): Promise<void> {
  return capped(analytics.setIdentity(userId, properties));
}
