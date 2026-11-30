'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import { deletePriceItem, listPriceItems, savePriceItem, type PriceItem, type PriceItemInput } from '@/lib/price-list';
import { track } from '@/lib/analytics';
import { useAuth } from './AuthProvider';

/** The signed-in venue's saved bottles, plus save and delete. Empty when signed out. */
export function usePriceList() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [items, setItems] = useState<PriceItem[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  }, [userId]);

  const save = useCallback(async (input: PriceItemInput): Promise<PriceItem> => {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    const saved = await savePriceItem(db, input);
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

  // Only show rows that belong to whoever is signed in right now.
  const visible = userId && loadedFor === userId ? items : [];
  return { signedIn: Boolean(userId), items: visible, loading: Boolean(userId) && loadedFor !== userId && !error, error, save, remove };
}
