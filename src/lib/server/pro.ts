import type { SupabaseClient } from '@supabase/supabase-js';
import { billingLive, coversShakewise, isProStatus } from '../billing';
import { codeGivesPro } from '../pro-codes';

/**
 * Can this venue use Pro features right now? Always yes during the beta (billing not live yet).
 * After that: the venue has an active, trialing or past-due subscription that covers Shakewise
 * (whoever on its team pays for it; a Searwise-only plan doesn't count, the both-apps one does),
 * or its owner or this person has an unexpired Pro code. A failed lookup says yes: a database
 * hiccup should never lock out someone who is paying.
 */
export async function hasProAccess(db: SupabaseClient, userId: string, venueId: string | null): Promise<boolean> {
  if (!billingLive()) return true;
  let owner: string | null = null;
  if (venueId) {
    const venue = await db.from('venues').select('user_id').eq('id', venueId).limit(1);
    owner = (venue.data?.[0] as { user_id?: string } | undefined)?.user_id ?? null;
  }
  const people = owner && owner !== userId ? [userId, owner] : [userId];
  const code = await db.from('pro_codes').select('pro_until').in('redeemed_by', people);
  if (!code.error && (code.data ?? []).some((r) => codeGivesPro(r as { pro_until?: string | null }))) return true;
  if (!venueId) return false;
  const { data, error } = await db.from('subscriptions').select('*').eq('venue_id', venueId);
  if (error) return true;
  return ((data ?? []) as { status?: string; product?: string | null }[]).some((r) => isProStatus(r.status) && coversShakewise(r));
}
