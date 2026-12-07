'use client';

import { useEffect } from 'react';
import { useAuth } from './AuthProvider';

const sentKey = (userId: string) => `shakewise:welcome-asked:${userId}`;
/** Accounts asked for on this page already (React can run an effect twice). */
const asked = new Set<string>();

/**
 * Asks the server for the welcome email once per account per browser after sign-in. The server
 * decides whether it's due (new accounts only, once ever), so asking twice is harmless.
 */
export default function WelcomeSender() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const token = session?.access_token ?? null;
  useEffect(() => {
    if (!userId || !token || asked.has(userId)) return;
    asked.add(userId);
    try {
      if (window.localStorage.getItem(sentKey(userId))) return;
    } catch {
      // Storage blocked: ask anyway; the server sends it once.
    }
    void fetch('/api/welcome', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (!res.ok) return;
        try {
          window.localStorage.setItem(sentKey(userId), '1');
        } catch {
          // Nothing to remember it in: fine.
        }
      })
      .catch(() => {});
  }, [userId, token]);
  return null;
}
