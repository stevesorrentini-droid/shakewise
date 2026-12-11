'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getSupabase } from '@/lib/supabase';
import {
  deletePriceItem,
  duplicateMessage,
  findDuplicate,
  insertPriceItemsWithIds,
  listPriceItems,
  RemovedElsewhereError,
  savePriceItem,
  validatePriceItem,
  type PriceItem,
  type PriceItemInput,
} from '@/lib/price-list';
import { track } from '@/lib/analytics';
import { useAuth } from './AuthProvider';
import { useVenue } from './VenueProvider';
import { loadUnsavedBottles, movedNotice, storeUnsavedBottles, toUnsavedBottle } from '@/lib/unsaved-bottles';

interface PriceListState {
  signedIn: boolean;
  /**
   * Signed out: bottles still work, but only in this tab until you sign in (that saves them).
   * Screens use this to say "Not saved yet".
   */
  unsaved: boolean;
  items: PriceItem[];
  loading: boolean;
  error: string | null;
  /** Something the user should know that happened outside this screen (e.g. on another device). */
  notice: string | null;
  dismissNotice: () => void;
  save: (input: PriceItemInput) => Promise<PriceItem>;
  remove: (item: PriceItem) => Promise<void>;
}

const noSubscription = () => () => {};

const TABS_CHANNEL = 'shakewise-price-list';
/** Lets other Shakewise tabs in this browser know the list changed, so they load it again. */
function tellOtherTabs() {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(TABS_CHANNEL);
  channel.postMessage('price-list-changed');
  channel.close();
}

const notReady = async () => {
  throw new Error('Accounts are not available right now.');
};

const PriceListContext = createContext<PriceListState>({
  signedIn: false,
  unsaved: false,
  items: [],
  loading: false,
  error: null,
  notice: null,
  dismissNotice: () => {},
  save: notReady,
  remove: notReady,
});

/**
 * The venue's bottles, shared by every tab. Signed in: saved to the account. Signed out: kept in
 * this tab only, and moved into the account on sign-in.
 */
export function usePriceList(): PriceListState {
  return useContext(PriceListContext);
}

export function PriceListProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  // Signed in, the list is one venue's. This provider is remade when the venue changes.
  const openVenue = useVenue().venue;
  const venueId = openVenue?.id ?? null;
  // Bottles from before signing in move only into a venue of your own, never one you joined.
  const ownVenue = openVenue?.role === 'owner';
  // save/remove read who's signed in, and which venue, at the moment they run.
  const userIdRef = useRef(userId);
  const venueIdRef = useRef(venueId);
  useEffect(() => {
    userIdRef.current = userId;
    venueIdRef.current = venueId;
  }, [userId, venueId]);
  const [items, setItems] = useState<PriceItem[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped to load the list again: when you come back to this tab, or after a conflict.
  const [reload, setReload] = useState(0);
  // Bottles added while signed out (kept in this tab). Shown only after hydration, so the
  // first render matches the server's, which can't see the tab's storage.
  const [unsaved, setUnsaved] = useState<PriceItem[]>(loadUnsavedBottles);
  const unsavedRef = useRef(unsaved);
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const keepUnsaved = useCallback((next: PriceItem[]) => {
    unsavedRef.current = next;
    storeUnsavedBottles(next);
    setUnsaved(next);
  }, []);

  // The same account may be open on another device. Pick up its changes when you switch back here.
  // Another tab of this browser says so directly (e.g. it just moved its bottles in after sign-in).
  useEffect(() => {
    if (!userId) return;
    const onShow = () => document.visibilityState === 'visible' && setReload((n) => n + 1);
    document.addEventListener('visibilitychange', onShow);
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(TABS_CHANNEL);
    if (channel) channel.onmessage = (e) => e.data === 'price-list-changed' && setReload((n) => n + 1);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      channel?.close();
    };
  }, [userId]);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !userId || !venueId) return;
    let cancelled = false;
    (async () => {
      try {
        let rows = await listPriceItems(db, venueId);
        // Just signed in with bottles from before: signing in is what saves them.
        const waiting = unsavedRef.current;
        if (waiting.length > 0 && ownVenue) {
          // Claimed by this load, so a second load running alongside (React runs effects twice
          // in development; a venue opening mounts this fresh) doesn't move them again.
          unsavedRef.current = [];
          const fresh = waiting.filter((b) => !findDuplicate({ ...b, id: undefined }, rows));
          let moved: PriceItem[];
          try {
            moved = await insertPriceItemsWithIds(db, fresh, venueId);
          } catch (e) {
            unsavedRef.current = waiting;
            throw e;
          }
          keepUnsaved([]);
          rows = [...rows, ...moved];
          tellOtherTabs();
          // Said even if a newer load took over: the move happened, and only this load knows it.
          setNotice(movedNotice(moved.length, waiting.length - fresh.length));
          track('unsaved_bottles_moved', { count: moved.length, skipped: waiting.length - fresh.length });
          // The newer load may have read the list before these went in.
          if (cancelled) setReload((n) => n + 1);
        }
        if (cancelled) return;
        setItems(rows);
        setLoadedFor(`${userId}:${venueId}`);
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load your prices.');
      }
    })();
    return () => {
      cancelled = true;
    };
    // ownVenue goes with venueId (the venue's role doesn't change while it's open).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, venueId, reload, keepUnsaved]);

  // The latest list, for the duplicate check (save itself never changes identity).
  const itemsRef = useRef<PriceItem[]>([]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const save = useCallback(async (input: PriceItemInput): Promise<PriceItem> => {
    if (!userIdRef.current) {
      // Signed out: same checks as the database, kept in this tab until sign-in.
      const problem = validatePriceItem(input);
      if (problem) throw new Error(problem);
      const duplicate = findDuplicate(input, unsavedRef.current);
      if (duplicate) throw new Error(duplicateMessage(duplicate));
      const bottle = toUnsavedBottle(input);
      keepUnsaved([...unsavedRef.current.filter((i) => i.id !== bottle.id), bottle]);
      track('price_item_saved', { category: bottle.category, is_new: !input.id, signed_in: false });
      return bottle;
    }
    const db = getSupabase();
    const venueAtSave = venueIdRef.current;
    if (!db || !venueAtSave) throw new Error('Accounts are not available right now.');
    const duplicate = findDuplicate(input, itemsRef.current);
    if (duplicate) throw new Error(duplicateMessage(duplicate));
    let saved: PriceItem;
    try {
      saved = await savePriceItem(db, input, venueAtSave);
    } catch (e) {
      if (e instanceof RemovedElsewhereError) {
        setNotice(e.message);
        setReload((n) => n + 1);
      }
      throw e;
    }
    setNotice(null);
    setItems((prev) => [...prev.filter((i) => i.id !== saved.id), saved]);
    track('price_item_saved', { category: saved.category, is_new: !input.id, signed_in: true });
    return saved;
  }, [keepUnsaved]);

  const remove = useCallback(async (item: PriceItem): Promise<void> => {
    if (!userIdRef.current) {
      keepUnsaved(unsavedRef.current.filter((i) => i.id !== item.id));
      return;
    }
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    await deletePriceItem(db, item.id);
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    track('price_item_deleted', { category: item.category });
  }, [keepUnsaved]);

  const value = useMemo<PriceListState>(() => {
    // Only show rows that belong to whoever is signed in right now; signed out, this tab's bottles.
    const visible = userId ? (loadedFor === `${userId}:${venueId}` ? items : []) : hydrated ? unsaved : [];
    return {
      signedIn: Boolean(userId),
      unsaved: !userId,
      items: visible,
      loading: Boolean(userId) && loadedFor !== `${userId}:${venueId}` && !error,
      error,
      notice: userId ? notice : null,
      dismissNotice: () => setNotice(null),
      save,
      remove,
    };
  }, [userId, venueId, loadedFor, items, unsaved, hydrated, error, notice, save, remove]);

  return <PriceListContext.Provider value={value}>{children}</PriceListContext.Provider>;
}

