'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { track } from '@/lib/analytics';

interface AuthState {
  /** False when Supabase isn't configured: account features are hidden. */
  enabled: boolean;
  session: Session | null;
  email: string | null;
  sendSignInLink: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  enabled: false,
  session: null,
  email: null,
  sendSignInLink: async () => {},
  signOut: async () => {},
});

export function useAuth(): AuthState {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    db.auth.getSession().then(({ data }) => {
      setEnabled(true);
      setSession(data.session);
    });
    const { data } = db.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'SIGNED_IN') track('signed_in', {});
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      enabled,
      session,
      email: session?.user.email ?? null,
      async sendSignInLink(email: string) {
        const db = getSupabase();
        if (!db) throw new Error('Accounts are not available right now.');
        const { error } = await db.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw new Error(error.message);
        track('sign_in_link_requested', {});
      },
      async signOut() {
        await getSupabase()?.auth.signOut();
      },
    }),
    [enabled, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
