/**
 * Venues: one login can run several bars. Each venue has its own bottles, cocktails, counts and
 * Pro plan (supabase/014_venues.sql). This file holds the venue rows, which one is open in this
 * browser, and the header that tells the server which venue a request is for.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** Your place in a venue: you own it, or you were invited in as a Manager or Staff. */
export type VenueRole = 'owner' | 'manager' | 'staff';

export interface Venue {
  id: string;
  name: string;
  /** The owner's account. */
  user_id: string;
  /** You in this venue (supabase/019_team_access.sql). */
  role: VenueRole;
  /** What was open last ("spirits", "cocktails", "batches", "inventory"...), for The Pass. */
  last_view: string | null;
  last_active_at: string | null;
  created_at: string;
}

export const VENUE_HEADER = 'x-shakewise-venue';
const OPEN_KEY = 'shakewise:venue';
/** Set once a venue is picked on The Pass, for this browser tab's session. */
const PICKED_KEY = 'shakewise:venue-picked';
const COLUMNS = 'id, user_id, name, last_view, last_active_at, created_at';
export const MAX_VENUE_NAME = 80;

let open: string | null = null;
const listeners = new Set<() => void>();

/** The venue open in this browser (remembered between visits). */
export function openVenueId(): string | null {
  if (open) return open;
  try {
    open = window.localStorage.getItem(OPEN_KEY);
  } catch {
    // Storage blocked: the first venue is used.
  }
  return open;
}

export function setOpenVenueId(id: string | null): void {
  open = id;
  try {
    if (id) window.localStorage.setItem(OPEN_KEY, id);
    else window.localStorage.removeItem(OPEN_KEY);
  } catch {
    // Storage blocked: remembered until the page closes.
  }
  listeners.forEach((l) => l());
}

export function subscribeOpenVenue(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Has a venue been picked on The Pass in this tab's session? */
export function venuePicked(): boolean {
  try {
    return window.sessionStorage.getItem(PICKED_KEY) === '1';
  } catch {
    return true;
  }
}

export function markVenuePicked(picked: boolean): void {
  try {
    if (picked) window.sessionStorage.setItem(PICKED_KEY, '1');
    else window.sessionStorage.removeItem(PICKED_KEY);
  } catch {
    // Storage blocked: The Pass shows until a venue is picked on this page.
  }
}

/** Tells an API route which venue the request is for (it checks the venue is yours). */
export function venueHeaders(): Record<string, string> {
  const id = openVenueId();
  return id ? { [VENUE_HEADER]: id } : {};
}

/** The venue to open: the one remembered here if it's still yours, else the first. */
export function chooseVenue(venues: Pick<Venue, 'id'>[], remembered: string | null): string | null {
  return venues.find((v) => v.id === remembered)?.id ?? venues[0]?.id ?? null;
}

export function cleanVenueName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_VENUE_NAME);
}

type VenueRow = Omit<Venue, 'role'>;

/** Each venue with your role in it, your own venues first (oldest first), then the ones you joined. */
export function withRoles(rows: VenueRow[], userId: string, memberships: { venue_id: string; role: string }[]): Venue[] {
  const roleOf = new Map(memberships.map((m) => [m.venue_id, m.role]));
  const venues = rows
    .map((v): Venue | null => {
      if (v.user_id === userId) return { ...v, role: 'owner' };
      const role = roleOf.get(v.id);
      return role === 'manager' || role === 'staff' ? { ...v, role } : null;
    })
    .filter((v): v is Venue => v !== null);
  return [...venues.filter((v) => v.role === 'owner'), ...venues.filter((v) => v.role !== 'owner')];
}

/** Every venue you own or were invited into. */
export async function listVenues(db: SupabaseClient, userId: string): Promise<Venue[]> {
  const [venues, members] = await Promise.all([
    db.from('venues').select(COLUMNS).order('created_at').order('id'),
    db.from('venue_members').select('venue_id, role').eq('user_id', userId),
  ]);
  if (venues.error) throw new Error(venues.error.message);
  // Before the team update reaches the database there's no members table: everything is yours.
  return withRoles((venues.data ?? []) as VenueRow[], userId, members.error ? [] : ((members.data ?? []) as { venue_id: string; role: string }[]));
}

/** The first venue you own: where your own device's bottles and cocktails move on first sign-in. */
export function firstOwnedVenueId(venues: Pick<Venue, 'id' | 'role'>[]): string | null {
  return venues.find((v) => v.role === 'owner')?.id ?? null;
}

/** Can you change prices, cocktails and batches here? Owners and Managers can; Staff can't. */
export function canEditVenue(venue: Pick<Venue, 'role'> | null | undefined): boolean {
  return !venue || venue.role !== 'staff';
}

export async function addVenue(db: SupabaseClient, name: string): Promise<Venue> {
  const clean = cleanVenueName(name);
  if (!clean) throw new Error('Give the venue a name.');
  const { data, error } = await db.from('venues').insert({ name: clean }).select(COLUMNS).single();
  if (error) throw new Error(error.message);
  return { ...(data as VenueRow), role: 'owner' };
}

export async function renameVenue(db: SupabaseClient, id: string, name: string): Promise<void> {
  const clean = cleanVenueName(name);
  if (!clean) throw new Error('Give the venue a name.');
  const { error } = await db.from('venues').update({ name: clean }).eq('id', id);
  if (error) throw new Error(error.message);
}

/** Deletes a venue and everything in it (bottles, cocktails, counts, deliveries). */
export async function deleteVenue(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('venues').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** Remembers what was open last, for the venue's glance on The Pass. Best effort. */
export async function touchVenue(db: SupabaseClient, id: string, view: string): Promise<void> {
  await db.from('venues').update({ last_view: view.slice(0, 20), last_active_at: new Date().toISOString() }).eq('id', id);
}
