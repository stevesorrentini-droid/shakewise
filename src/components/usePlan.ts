'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { billingTurnedOn, coversShakewise, isProStatus, planFor, trialEligible, type Plan } from '@/lib/billing';
import { getSupabase } from '@/lib/supabase';
import { sharedVenuePlan } from '@/lib/team';
import { useAuth } from './AuthProvider';
import { useCodeGrant } from './useCodeGrant';
import { useVenue } from './VenueProvider';

const noSubscription = () => () => {};

export type PlanInfo = {
  plan: Plan | 'loading' | null;
  /** True when this account can still start the free trial (it has never had a subscription). */
  trial: boolean;
};

type Sub = { status?: string; venue_id?: string | null; product?: string | null };

/**
 * The open venue's plan: Pro if any of its Shakewise (or both-apps) subscriptions is live. A
 * Searwise-only plan doesn't count here. The trial is once per person, across both apps.
 */
export function venuePlan(rows: Sub[], venueId: string | null): { status: string | null; hasRow: boolean } {
  const mine = rows.filter((r) => r.venue_id === venueId && coversShakewise(r));
  return { status: (mine.find((r) => isProStatus(r.status)) ?? mine[0])?.status ?? null, hasRow: rows.length > 0 };
}

/**
 * The open venue's plan, for locking Pro features:
 * 'beta' (billing off: everything free), 'pro', 'free', or 'loading' while it's checked.
 * Null when signed out.
 */
export function usePlan(): Plan | 'loading' | null {
  return usePlanInfo().plan;
}

/** The plan, plus whether an Upgrade button should offer the free trial. */
export function usePlanInfo(): PlanInfo {
  const { session } = useAuth();
  const openVenue = useVenue().venue;
  const venueId = openVenue?.id ?? null;
  // A venue you were invited into uses its owner's plan, which only the database can tell you.
  const shared = Boolean(openVenue && openVenue.role !== 'owner');
  const userId = session?.user.id ?? null;
  const key = userId && venueId ? `${userId}:${venueId}` : null;
  // Billing on/off comes from the build and this browser's preview switch: only known in the browser.
  const billingOn = useSyncExternalStore(noSubscription, billingTurnedOn, () => false);
  const [loaded, setLoaded] = useState<{ key: string; status: string | null; hasRow: boolean; failed: boolean } | null>(null);
  const code = useCodeGrant(billingOn);

  useEffect(() => {
    const db = getSupabase();
    if (!billingOn || !db || !userId || !key) return;
    let cancelled = false;
    if (shared) {
      sharedVenuePlan(db, venueId!)
        .then((plan) => !cancelled && setLoaded({ key, status: plan === 'pro' ? 'active' : null, hasRow: true, failed: false }))
        // A failed check never locks anyone out: the database still guards saving.
        .catch(() => !cancelled && setLoaded({ key, status: 'active', hasRow: true, failed: true }));
      return () => {
        cancelled = true;
      };
    }
    void db
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .then(({ data, error }) => {
        if (cancelled) return;
        // A failed check never locks someone out who may be paying: the database still guards saving.
        const found = venuePlan((data ?? []) as Sub[], venueId);
        setLoaded({ key, status: error ? 'active' : found.status, hasRow: found.hasRow, failed: Boolean(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [billingOn, userId, venueId, key, shared]);

  if (!userId) return { plan: null, trial: false };
  if (!billingOn) return { plan: 'beta', trial: false };
  // A Pro code gives Pro on every venue of the account, no card.
  if (code.active) return { plan: 'pro', trial: false };
  if (!loaded || loaded.key !== key || !code.loaded) return { plan: 'loading', trial: false };
  return {
    plan: planFor(true, loaded.status),
    trial: trialEligible(loaded.hasRow ? { status: loaded.status } : null, !loaded.failed),
  };
}
