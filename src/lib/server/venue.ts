import type { SupabaseClient } from '@supabase/supabase-js';
import { VENUE_HEADER } from '../venues';

/**
 * The venue a request is for: the one its header names, if it's this person's, else their first.
 * (A tab opened before venues existed sends no header, and gets the venue its data moved into.)
 * Null only when the person has no venue at all.
 */
export async function venueFor(req: Request, db: SupabaseClient, userId: string): Promise<string | null> {
  const asked = req.headers.get(VENUE_HEADER);
  let query = db.from('venues').select('id').eq('user_id', userId);
  query = asked ? query.eq('id', asked) : query.order('created_at').order('id');
  const { data } = await query.limit(1);
  return (data?.[0] as { id?: string } | undefined)?.id ?? null;
}
