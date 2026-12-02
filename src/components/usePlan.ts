'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { billingTurnedOn, planFor, type Plan } from '@/lib/billing';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';

const noSubscription = () => () => {};

/**
 * The signed-in account's plan, for locking Pro features:
 * 'beta' (billing off: everything free), 'pro', 'free', or 'loading' while it's checked.
 * Null when signed out.
 */
export function usePlan(): Plan | 'loading' | null {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  // Billing on/off comes from the build and this browser's preview switch: only known in the browser.
  const billingOn = useSyncExternalStore(noSubscription, billingTurnedOn, () => false);
  const [loaded, setLoaded] = useState<{ userId: string; status: string | null } | null>(null);

  useEffect(() => {
    const db = getSupabase();
    if (!billingOn || !db || !userId) return;
    let cancelled = false;
    void db
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .limit(1)
      .then(({ data, error }) => {
        if (cancelled) return;
        // A failed check never locks someone out who may be paying: the database still guards saving.
        const status = error ? 'active' : ((data?.[0] as { status?: string } | undefined)?.status ?? null);
        setLoaded({ userId, status });
      });
    return () => {
      cancelled = true;
    };
  }, [billingOn, userId]);

  if (!userId) return null;
  if (!billingOn) return 'beta';
  if (!loaded || loaded.userId !== userId) return 'loading';
  return planFor(true, loaded.status);
}
