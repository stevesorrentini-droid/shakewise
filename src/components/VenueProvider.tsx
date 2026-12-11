'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getSupabase } from '@/lib/supabase';
import {
  addVenue,
  canEditVenue,
  chooseVenue,
  deleteVenue,
  listVenues,
  markVenuePicked,
  openVenueId,
  renameVenue,
  setOpenVenueId,
  subscribeOpenVenue,
  type Venue,
} from '@/lib/venues';
import { useAuth } from './AuthProvider';

export interface VenueState {
  /** signed-out: no venues (guests keep bottles in the tab). */
  status: 'signed-out' | 'loading' | 'ready' | 'error';
  venues: Venue[];
  /** The venue open now. */
  venue: Venue | null;
  error: string | null;
  open: (id: string) => void;
  add: (name: string) => Promise<Venue>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Takes a venue you've just left off the list (and closes it if it was open). */
  forget: (id: string) => void;
  reload: () => void;
}

const notReady = () => Promise.reject(new Error('Sign in first.'));
const VenueContext = createContext<VenueState>({
  status: 'signed-out',
  venues: [],
  venue: null,
  error: null,
  open: () => {},
  add: notReady,
  rename: notReady,
  remove: notReady,
  forget: () => {},
  reload: () => {},
});

export function useVenue(): VenueState {
  return useContext(VenueContext);
}

/**
 * Can you change prices, cocktails and batches in the open venue? Yes for owners and Managers (and
 * signed out, on your own tab). Staff see everything and count, but change nothing else: the
 * database refuses it anyway, so their screens hide what wouldn't save.
 */
export function useCanEdit(): boolean {
  return canEditVenue(useContext(VenueContext).venue);
}

/** The signed-in account's venues, and which one is open in this browser. */
export function VenueProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [loaded, setLoaded] = useState<{ userId: string; venues: Venue[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const remembered = useSyncExternalStore(subscribeOpenVenue, openVenueId, () => null);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !userId) return;
    let cancelled = false;
    (async () => {
      try {
        let venues = await listVenues(db, userId);
        // Every account gets a venue of its own when it's made; this covers one made before that.
        if (!venues.some((v) => v.role === 'owner')) venues = [await addVenue(db, 'My venue'), ...venues];
        if (!cancelled) {
          setLoaded({ userId, venues });
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load your venues.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, reloads]);

  const venues = useMemo(() => (loaded && loaded.userId === userId ? loaded.venues : []), [loaded, userId]);
  const venueId = chooseVenue(venues, remembered);

  const open = useCallback((id: string) => {
    setOpenVenueId(id);
    markVenuePicked(true);
  }, []);

  const add = useCallback(async (name: string) => {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    const venue = await addVenue(db, name);
    // Your own venues stay ahead of the ones you joined.
    setLoaded((prev) =>
      prev ? { ...prev, venues: [...prev.venues.filter((v) => v.role === 'owner'), venue, ...prev.venues.filter((v) => v.role !== 'owner')] } : prev,
    );
    return venue;
  }, []);

  const rename = useCallback(async (id: string, name: string) => {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    await renameVenue(db, id, name);
    setReloads((n) => n + 1);
  }, []);

  const remove = useCallback(async (id: string) => {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    await deleteVenue(db, id);
    if (openVenueId() === id) setOpenVenueId(null);
    setLoaded((prev) => (prev ? { ...prev, venues: prev.venues.filter((v) => v.id !== id) } : prev));
  }, []);

  const forget = useCallback((id: string) => {
    if (openVenueId() === id) setOpenVenueId(null);
    setLoaded((prev) => (prev ? { ...prev, venues: prev.venues.filter((v) => v.id !== id) } : prev));
  }, []);

  const reload = useCallback(() => setReloads((n) => n + 1), []);

  const value = useMemo<VenueState>(
    () => ({
      status: !userId ? 'signed-out' : error && venues.length === 0 ? 'error' : venues.length ? 'ready' : 'loading',
      venues,
      venue: venues.find((v) => v.id === venueId) ?? null,
      error,
      open,
      add,
      rename,
      remove,
      forget,
      reload,
    }),
    [userId, error, venues, venueId, open, add, rename, remove, forget, reload],
  );
  return <VenueContext.Provider value={value}>{children}</VenueContext.Provider>;
}
