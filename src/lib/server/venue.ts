import type { SupabaseClient } from '@supabase/supabase-js';
import { VENUE_HEADER, type VenueRole } from '../venues';

/**
 * The venue a request is for, and the person's role in it: the venue its header names if they
 * own it or were invited into it, else their own first venue. (A tab opened before venues existed
 * sends no header, and gets the venue its data moved into.) Null only when there's no such venue.
 * `db` is the server's client (secret key), so this check is what keeps people to their venues.
 */
export async function venueAccessFor(req: Request, db: SupabaseClient, userId: string): Promise<{ id: string; role: VenueRole } | null> {
  const asked = req.headers.get(VENUE_HEADER);
  if (asked) {
    const own = await db.from('venues').select('id').eq('id', asked).eq('user_id', userId).limit(1);
    if (own.data?.length) return { id: asked, role: 'owner' };
    // Before the team update reaches the database there's no members table: no shared venues.
    const member = await db.from('venue_members').select('role').eq('venue_id', asked).eq('user_id', userId).limit(1);
    const role = (member.data?.[0] as { role?: string } | undefined)?.role;
    if (role === 'manager' || role === 'staff') return { id: asked, role };
    return null;
  }
  const { data } = await db.from('venues').select('id').eq('user_id', userId).order('created_at').order('id').limit(1);
  const id = (data?.[0] as { id?: string } | undefined)?.id;
  return id ? { id, role: 'owner' } : null;
}

/** The venue a request is for (see venueAccessFor). */
export async function venueFor(req: Request, db: SupabaseClient, userId: string): Promise<string | null> {
  return (await venueAccessFor(req, db, userId))?.id ?? null;
}
