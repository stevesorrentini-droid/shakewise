'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase } from '@/lib/supabase';
import {
  COCKTAILS_CHANGED_EVENT,
  deleteAccountCocktail,
  listAccountCocktails,
  loadLocalCocktails,
  saveAccountCocktails,
  saveLocalCocktails,
  type SavedCocktail,
} from '@/lib/cocktails';
import { track } from '@/lib/analytics';
import { useAuth } from './AuthProvider';

export type SyncStatus = 'device' | 'loading' | 'saving' | 'saved' | 'error';

/** Wait this long after the last keystroke before saving to the account. */
const SAVE_DELAY_MS = 700;

export type Change = { saved?: string; deleted?: string };

/**
 * Where cocktails live:
 *  - signed out: this device only (as before);
 *  - signed in: the account, so they follow you to any device.
 * The first time an account has no cocktails, this device's cocktails are moved into it.
 */
export function useCocktailStore() {
  const { session, beforeSignOut } = useAuth();
  const userId = session?.user.id ?? null;

  const [local, setLocal] = useState<SavedCocktail[]>(loadLocalCocktails);
  const [account, setAccount] = useState<SavedCocktail[]>([]);
  const [accountFor, setAccountFor] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncStatus>('device');
  const [error, setError] = useState<string | null>(null);

  const latest = useRef<SavedCocktail[]>([]);
  // This device's list, read once. Uploading the same list (same ids) twice can't create duplicates.
  const deviceList = useRef(local);
  const pending = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // Deletes and saves on their way to the account. A refresh waits until there are none.
  const inFlight = useRef(0);
  // Whose cocktails were last loaded, so a refresh never moves this device's cocktails in again.
  const loadedUser = useRef<string | null>(null);
  // Bumped to load the account again when you switch back to this tab (it may have changed on another device).
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!userId) return;
    const onShow = () => {
      if (document.visibilityState === 'visible' && pending.current.size === 0 && inFlight.current === 0) {
        setReload((n) => n + 1);
      }
    };
    // Saved from elsewhere in this tab (a price fix after an invoice): load again unless an edit is on its way.
    const onChanged = () => {
      if (pending.current.size === 0 && inFlight.current === 0) setReload((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener(COCKTAILS_CHANGED_EVENT, onChanged);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener(COCKTAILS_CHANGED_EVENT, onChanged);
    };
  }, [userId]);

  // Load (and, the first time, move this device's cocktails into) the account.
  useEffect(() => {
    const db = getSupabase();
    if (!db || !userId) return;
    let cancelled = false;
    const refreshing = loadedUser.current === userId;
    (async () => {
      try {
        let list = await listAccountCocktails(db);
        // An edit started while this was loading is newer than what came back: keep it.
        if (refreshing && (pending.current.size > 0 || inFlight.current > 0)) return;
        if (list.length === 0 && !refreshing) {
          const fromDevice = deviceList.current;
          await saveAccountCocktails(db, fromDevice);
          list = fromDevice;
          track('cocktails_moved_to_account', { cocktail_count: fromDevice.length });
        }
        if (cancelled) return;
        loadedUser.current = userId;
        latest.current = list;
        setAccount(list);
        setAccountFor(userId);
        setStatus('saved');
        setError(null);
      } catch (e) {
        if (cancelled) return;
        setStatus('error');
        setError(e instanceof Error ? e.message : 'Could not load your cocktails.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, reload]);

  const usingAccount = Boolean(userId) && accountFor === userId;

  const saveNow = useCallback(async (id: string) => {
    const db = getSupabase();
    const cocktail = latest.current.find((c) => c.id === id);
    pending.current.delete(id);
    if (!db || !cocktail) return;
    inFlight.current++;
    try {
      await saveAccountCocktails(db, [cocktail]);
      if (pending.current.size === 0) setStatus('saved');
    } catch (e) {
      setStatus('error');
      setError(e instanceof Error ? e.message : 'Could not save. Check your connection.');
    } finally {
      inFlight.current--;
    }
  }, []);

  /** Send every edit still waiting for its save delay, now. */
  const flush = useCallback(async () => {
    const waiting = [...pending.current];
    for (const [, timer] of waiting) clearTimeout(timer);
    await Promise.all(waiting.map(([id]) => saveNow(id)));
  }, [saveNow]);

  // Signing out waits for these, so an edit made a moment before isn't lost.
  useEffect(() => beforeSignOut(flush), [beforeSignOut, flush]);

  // Save anything still waiting when the tab is hidden or closed.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    const onPageHide = () => void flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flush]);

  /** Replace the list. `change` says which cocktail was edited or deleted so only that one is sent. */
  const commit = useCallback(
    (next: SavedCocktail[], change: Change) => {
      if (!usingAccount) {
        setLocal(next);
        saveLocalCocktails(next);
        return;
      }
      latest.current = next;
      setAccount(next);
      setStatus('saving');
      const db = getSupabase();
      if (change.deleted && db) {
        // Cancel any save still waiting for this cocktail so it can't come back after the delete.
        clearTimeout(pending.current.get(change.deleted));
        pending.current.delete(change.deleted);
        inFlight.current++;
        deleteAccountCocktail(db, change.deleted)
          .then(() => pending.current.size === 0 && setStatus('saved'))
          .catch((e: Error) => {
            setStatus('error');
            setError(e.message);
          })
          .finally(() => inFlight.current--);
      }
      if (change.saved) {
        const id = change.saved;
        clearTimeout(pending.current.get(id));
        pending.current.set(id, setTimeout(() => void saveNow(id), SAVE_DELAY_MS));
      }
    },
    [usingAccount, saveNow],
  );

  const loading = Boolean(userId) && !usingAccount && status !== 'error';
  return {
    cocktails: usingAccount ? account : local,
    commit,
    /** Send edits still waiting for the save delay now (before another screen loads the list). */
    flush,
    syncedToAccount: usingAccount,
    status: !userId ? ('device' as const) : loading ? ('loading' as const) : status,
    error,
  };
}
