'use client';

import { useEffect, useState } from 'react';
import { CODE_APPLIED_EVENT, codeGivesPro } from '@/lib/pro-codes';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';

export type CodeGrant = {
  /** False until the account's code has been looked up. */
  loaded: boolean;
  /** When Pro from a code ends, if the account used one (it may have run out). */
  proUntil: string | null;
  /** True while that code still gives Pro. */
  active: boolean;
};

/** The signed-in account's Pro code, if it used one. Looks again whenever a code is applied. */
export function useCodeGrant(enabled = true): CodeGrant {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<{ userId: string; proUntil: string | null } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const again = () => setTick((n) => n + 1);
    window.addEventListener(CODE_APPLIED_EVENT, again);
    return () => window.removeEventListener(CODE_APPLIED_EVENT, again);
  }, []);

  useEffect(() => {
    const db = getSupabase();
    if (!enabled || !db || !userId) return;
    let cancelled = false;
    void db
      .from('pro_codes')
      .select('pro_until')
      .eq('redeemed_by', userId)
      .then(({ data, error }) => {
        if (cancelled) return;
        // No table yet, or a hiccup: as if no code. Subscriptions and the database still decide.
        const rows = error ? [] : ((data ?? []) as { pro_until: string | null }[]);
        const best = rows.map((r) => r.pro_until).filter((x): x is string => Boolean(x)).sort().pop() ?? null;
        setState({ userId, proUntil: best });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, userId, tick]);

  if (!userId || !state || state.userId !== userId) return { loaded: false, proUntil: null, active: false };
  return { loaded: true, proUntil: state.proUntil, active: codeGivesPro({ pro_until: state.proUntil }) };
}
