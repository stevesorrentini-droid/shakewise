'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import { chosenRole, roleOf, saveRole, setChosenRole, subscribeChosenRole, type Role } from '@/lib/role';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';

/** The signed-in person's role (null until chosen), and a way to choose or change it. */
export function useRole(): { role: Role | null; choose: (role: Role, from: 'first_sign_in' | 'account') => Promise<void> } {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const local = useSyncExternalStore(
    subscribeChosenRole,
    () => chosenRole(userId),
    () => null,
  );
  const role = local ?? roleOf(session);

  const choose = useCallback(
    async (next: Role, from: 'first_sign_in' | 'account') => {
      const db = getSupabase();
      if (!db || !userId) return;
      await saveRole(db, next);
      // Shown at once, without waiting for the account to say it changed.
      setChosenRole(userId, next);
      track('role_chosen', { role: next, from });
    },
    [userId],
  );

  return { role, choose };
}
