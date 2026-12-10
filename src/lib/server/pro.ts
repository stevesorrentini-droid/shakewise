import type { SupabaseClient } from '@supabase/supabase-js';
import { billingLive, coversShakewise, isProStatus } from '../billing';
import { codeGivesPro } from '../pro-codes';

/**
 * Can this venue use Pro features right now? Always yes during the beta (billing not live yet).
 * After that, with an active, trialing or past-due subscription for that venue, or an unexpired
 * Pro code on the account. A Searwise-only subscription doesn't count; the both-apps one does. A failed lookup says yes: a database hiccup should never lock out
 * someone who is paying.
 */
export async function hasProAccess(db: SupabaseClient, userId: string, venueId: string | null): Promise<boolean> {
  if (!billingLive()) return true;
  const code = await db.from('pro_codes').select('pro_until').eq('redeemed_by', userId);
  if (!code.error && (code.data ?? []).some((r) => codeGivesPro(r as { pro_until?: string | null }))) return true;
  if (!venueId) return false;
  const { data, error } = await db.from('subscriptions').select('*').eq('user_id', userId).eq('venue_id', venueId);
  if (error) return true;
  return ((data ?? []) as { status?: string; product?: string | null }[]).some((r) => isProStatus(r.status) && coversShakewise(r));
}
