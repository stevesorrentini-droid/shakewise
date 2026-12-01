'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getSupabase } from '@/lib/supabase';
import {
  deletePriceItem,
  duplicateMessage,
  findDuplicate,
  listPriceItems,
  RemovedElsewhereError,
  savePriceItem,
  type PriceItem,
  type PriceItemInput,
} from '@/lib/price-list';
import { track } from '@/lib/analytics';
import { useAuth } from './AuthProvider';

interface PriceListState {
  signedIn: boolean;
  items: PriceItem[];
  loading: boolean;
  error: string | null;
  /** Something the user should know that happened outside this screen (e.g. on another device). */
  notice: string | null;
  dismissNotice: () => void;
  save: (input: PriceItemInput) => Promise<PriceItem>;
  remove: (item: PriceItem) => Promise<void>;
}

const notReady = async () => {
  throw new Error('Accounts are not available right now.');
};

const PriceListContext = createContext<PriceListState>({
  signedIn: false,
  items: [],
  loading: false,
  error: null,
  notice: null,
  dismissNotice: () => {},
  save: notReady,
  remove: notReady,
});

/** The signed-in venue's saved items, shared by every tab. Empty when signed out. */
export function usePriceList(): PriceListState {
  return useContext(PriceListContext);
}

export function PriceListProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [items, setItems] = useState<PriceItem[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped to load the list again: when you come back to this tab, or after a conflict.
  const [reload, setReload] = useState(0);

  // The same account may be open on another device. Pick up its changes when you switch back here.
  useEffect(() => {
    if (!userId) return;
    const onShow = () => document.visibilityState === 'visible' && setReload((n) => n + 1);
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [userId]);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !userId) return;
    let cancelled = false;
    listPriceItems(db)
      .then((rows) => {
        if (cancelled) return;
        setItems(rows);
        setLoadedFor(userId);
        setError(null);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, reload]);

  // The latest list, for the duplicate check (save itself never changes identity).
  const itemsRef = useRef<PriceItem[]>([]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const save = useCallback(async (input: PriceItemInput): Promise<PriceItem> => {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    const duplicate = findDuplicate(input, itemsRef.current);
    if (duplicate) throw new Error(duplicateMessage(duplicate));
    let saved: PriceItem;
    try {
      saved = await savePriceItem(db, input);
    } catch (e) {
      if (e instanceof RemovedElsewhereError) {
        setNotice(e.message);
        setReload((n) => n + 1);
      }
      throw e;
    }
    setNotice(null);
    setItems((prev) => [...prev.filter((i) => i.id !== saved.id), saved]);
    track('price_item_saved', { category: saved.category, is_new: !input.id });
    return saved;
  }, []);

  const remove = useCallback(async (item: PriceItem): Promise<void> => {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    await deletePriceItem(db, item.id);
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    track('price_item_deleted', { category: item.category });
  }, []);

  const value = useMemo<PriceListState>(() => {
    // Only show rows that belong to whoever is signed in right now.
    const visible = userId && loadedFor === userId ? items : [];
    return {
      signedIn: Boolean(userId),
      items: visible,
      loading: Boolean(userId) && loadedFor !== userId && !error,
      error,
      notice: userId ? notice : null,
      dismissNotice: () => setNotice(null),
      save,
      remove,
    };
  }, [userId, loadedFor, items, error, notice, save, remove]);

  return <PriceListContext.Provider value={value}>{children}</PriceListContext.Provider>;
}
