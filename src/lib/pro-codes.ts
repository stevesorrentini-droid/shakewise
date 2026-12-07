/**
 * Pro codes: a code gives one account Shakewise Pro for a number of days (30 by default), with no
 * card. Used during the beta, the days start when the beta ends, so they're never spent while
 * everything is free anyway. Pure functions only, shared by the browser and the server.
 */

import { BETA_ENDS_AT, billingStartsAt } from './billing';

/** A code as typed or linked: case, spaces and dashes in odd places don't matter. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return code.length >= 4 && code.length <= 40 ? code : null;
}

/** When a code's free days start: now, or the end of the beta if that's later. */
export function codeStartsAt(now: number, billingStarts: number | null = billingStartsAt()): number {
  const betaEnd = billingStarts ?? Date.parse(BETA_ENDS_AT);
  return Math.max(now, betaEnd);
}

/** The last moment of Pro from a code used now. */
export function codeProUntil(now: number, days: number, billingStarts: number | null = billingStartsAt()): Date {
  return new Date(codeStartsAt(now, billingStarts) + days * 24 * 60 * 60 * 1000);
}

/** Does this code row still give Pro? */
export function codeGivesPro(row: { pro_until?: string | null } | null | undefined, now = Date.now()): boolean {
  if (!row?.pro_until) return false;
  const until = Date.parse(row.pro_until);
  return !Number.isNaN(until) && until > now;
}

/** "Jan 31, 2027" */
export function codeDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
}

/** A code from a link (?code=…) waits here until the person has signed in. */
export const PENDING_CODE_KEY = 'shakewise:pro-code';

export function readPendingCode(): string | null {
  try {
    return normalizeCode(window.localStorage.getItem(PENDING_CODE_KEY));
  } catch {
    return null;
  }
}

const PENDING_EVENT = 'shakewise:pro-code-pending';

export function setPendingCode(code: string | null): void {
  try {
    if (code) window.localStorage.setItem(PENDING_CODE_KEY, code);
    else window.localStorage.removeItem(PENDING_CODE_KEY);
  } catch {
    // Storage blocked: the code can still be typed in by hand.
  }
  window.dispatchEvent(new Event(PENDING_EVENT));
}

/** For useSyncExternalStore: told when the waiting code changes. */
export function subscribePendingCode(onChange: () => void): () => void {
  window.addEventListener(PENDING_EVENT, onChange);
  return () => window.removeEventListener(PENDING_EVENT, onChange);
}

/** Takes ?code=… from the address bar into storage, and tidies the address. Returns the code. */
export function takeCodeFromUrl(): string | null {
  const url = new URL(window.location.href);
  const code = normalizeCode(url.searchParams.get('code'));
  if (!url.searchParams.has('code')) return null;
  url.searchParams.delete('code');
  window.history.replaceState(null, '', url);
  if (code) setPendingCode(code);
  return code;
}

/** Told across the page when a code has been applied, so every plan check looks again. */
export const CODE_APPLIED_EVENT = 'shakewise:pro-code-applied';
