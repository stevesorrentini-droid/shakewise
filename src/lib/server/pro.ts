import type { SupabaseClient } from '@supabase/supabase-js';
import { isProStatus } from '../billing';

/**
 * Can this account use Pro features right now? Always yes while billing is off (the beta).
 * Once NEXT_PUBLIC_BILLING_ENABLED=true, only an active, trialing or past-due subscription.
 * A failed lookup says yes: a database hiccup should never lock out someone who is paying.
 */
export async function hasProAccess(db: SupabaseClient, userId: string): Promise<boolean> {
  if (process.env.NEXT_PUBLIC_BILLING_ENABLED !== 'true') return true;
  const { data, error } = await db.from('subscriptions').select('status').eq('user_id', userId).limit(1);
  if (error) return true;
  return isProStatus((data?.[0] as { status?: string } | undefined)?.status);
}

