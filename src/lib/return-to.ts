/**
 * Where to land after signing in. Google, Apple and the email link all come back as a fresh page,
 * which opens on Costing; someone who started from Inventory ("Count your own bar") should land
 * back in Inventory. Kept in this browser (an email link can open a new tab) for an hour.
 */
import type { SignInSource } from './analytics';

const KEY = 'shakewise:return-to';
const PASS_KEY = 'shakewise:pass-after-sign-in';
const MAX_AGE_MS = 60 * 60 * 1000;

export type ReturnView = 'inventory';

/**
 * Called as a sign-in starts. Only Inventory (and its sales report) is remembered; any other start
 * clears an old one. Signing in from the header (not mid-task) asks for The Pass once it's done.
 */
export function rememberReturnTo(from: SignInSource, now = Date.now()): void {
  try {
    if (from === 'inventory' || from === 'sales_report') window.localStorage.setItem(KEY, JSON.stringify({ view: 'inventory', at: now }));
    else window.localStorage.removeItem(KEY);
    if (from === 'header') window.localStorage.setItem(PASS_KEY, String(now));
    else window.localStorage.removeItem(PASS_KEY);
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

/** Is a landing view waiting (without using it up)? The Pass steps aside so it can happen. */
export function hasReturnTo(now = Date.now()): boolean {
  try {
    const raw = window.localStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as { at?: number }) : null;
    return Boolean(saved && typeof saved.at === 'number' && now - saved.at <= MAX_AGE_MS);
  } catch {
    return false;
  }
}

/** Was the sign-in that just finished started from the header, to get to The Pass? */
export function wantsPassAfterSignIn(now = Date.now()): boolean {
  try {
    const at = Number(window.localStorage.getItem(PASS_KEY));
    return at > 0 && now - at <= MAX_AGE_MS;
  } catch {
    return false;
  }
}

/** A venue was opened: the sign-in that asked for The Pass is done with it. */
export function clearPassAfterSignIn(): void {
  try {
    window.localStorage.removeItem(PASS_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
