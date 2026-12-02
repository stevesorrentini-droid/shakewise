'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { billingTurnedOn, planFor, trialEligible, type Plan } from '@/lib/billing';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';

const noSubscription = () => () => {};

export type PlanInfo = {
  plan: Plan | 'loading' | null;
  /** True when this account can still start the free trial (it has never had a subscription). */
  trial: boolean;
};

/**
 * The signed-in account's plan, for locking Pro features:
 * 'beta' (billing off: everything free), 'pro', 'free', or 'loading' while it's checked.
 * Null when signed out.
 */
export function usePlan(): Plan | 'loading' | null {
  return usePlanInfo().plan;
}

/** The plan, plus whether an Upgrade button should offer the free trial. */
export function usePlanInfo(): PlanInfo {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  // Billing on/off comes from the build and this browser's preview switch: only known in the browser.
  const billingOn = useSyncExternalStore(noSubscription, billingTurnedOn, () => false);
  const [loaded, setLoaded] = useState<{ userId: string; status: string | null; hasRow: boolean; failed: boolean } | null>(null);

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
        const row = data?.[0] as { status?: string } | undefined;
        const status = error ? 'active' : (row?.status ?? null);
        setLoaded({ userId, status, hasRow: Boolean(row), failed: Boolean(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [billingOn, userId]);

  if (!userId) return { plan: null, trial: false };
  if (!billingOn) return { plan: 'beta', trial: false };
  if (!loaded || loaded.userId !== userId) return { plan: 'loading', trial: false };
  return {
    plan: planFor(true, loaded.status),
    trial: trialEligible(loaded.hasRow ? { status: loaded.status } : null, !loaded.failed),
  };
}
