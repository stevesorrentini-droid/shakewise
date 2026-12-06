import { track } from './analytics';
import { venueHeaders } from '@/lib/venues';

/** Opens Stripe checkout for Pro. Throws a plain-English error if it can't. */
export async function startCheckout(accessToken: string, from: string): Promise<void> {
  track('upgrade_clicked', {});
  track('pro_feature_upgrade', { from });
  const res = await fetch('/api/billing/checkout', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, ...venueHeaders() } });
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !body.url) throw new Error(body.error ?? 'Something went wrong. Try again.');
  window.location.assign(body.url);
}
