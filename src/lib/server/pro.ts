import type { SupabaseClient } from '@supabase/supabase-js';
import { isProStatus } from '../billing';

/**
 * Can this venue use Pro features right now? Always yes while billing is off (the beta).
 * Once NEXT_PUBLIC_BILLING_ENABLED=true, only with an active, trialing or past-due subscription
 * for that venue. A failed lookup says yes: a database hiccup should never lock out someone who is paying.
 */
export async function hasProAccess(db: SupabaseClient, userId: string, venueId: string | null): Promise<boolean> {
  if (process.env.NEXT_PUBLIC_BILLING_ENABLED !== 'true') return true;
  if (!venueId) return false;
  const { data, error } = await db.from('subscriptions').select('status').eq('user_id', userId).eq('venue_id', venueId);
  if (error) return true;
  return (data ?? []).some((r) => isProStatus((r as { status?: string }).status));
}

