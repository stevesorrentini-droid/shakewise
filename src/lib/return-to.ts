/**
 * Where to land after signing in. Google, Apple and the email link all come back as a fresh page,
 * which opens on Costing; someone who started from Inventory ("Count your own bar") should land
 * back in Inventory. Kept in this browser (an email link can open a new tab) for an hour.
 */
import type { SignInSource } from './analytics';

const KEY = 'shakewise:return-to';
const MAX_AGE_MS = 60 * 60 * 1000;

export type ReturnView = 'inventory';

/** Called as a sign-in starts. Only Inventory (and its sales report) is remembered; any other start clears an old one. */
export function rememberReturnTo(from: SignInSource, now = Date.now()): void {
  try {
    if (from === 'inventory' || from === 'sales_report') window.localStorage.setItem(KEY, JSON.stringify({ view: 'inventory', at: now }));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: they land on Costing, as before.
  }
}

/** The view to open now that they're signed in (once: it's cleared as it's read). */
export function takeReturnTo(now = Date.now()): ReturnView | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    window.localStorage.removeItem(KEY);
    const saved = JSON.parse(raw) as { view?: string; at?: number };
    if (saved.view !== 'inventory' || typeof saved.at !== 'number' || now - saved.at > MAX_AGE_MS) return null;
    return 'inventory';
  } catch {
    return null;
  }
}
