import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase: accounts and each venue's saved price list.
 * The URL and publishable key are public; row-level security in the database
 * (supabase/001_price_items.sql) makes sure each account only sees its own rows.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

let client: SupabaseClient | null = null;

/** The browser's Supabase client, or null when accounts aren't configured (the free calculator still works). */
export function getSupabase(): SupabaseClient | null {
  if (typeof window === 'undefined') return null;
  if (!url || !key) {
    if (process.env.NODE_ENV === 'development') {
      console.error(
        new Error('NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are needed for accounts. Add them to .env.local.'),
      );
    }
    return null;
  }
  client ??= createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // "implicit" lets an email sign-in link work even when it opens in a different
      // browser than the one that asked for it (common on phones: mail app vs Safari).
      flowType: 'implicit',
    },
  });
  return client;
}
