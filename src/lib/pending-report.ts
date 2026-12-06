import type { ReportLineInput } from './menu-report';
import { venueHeaders } from '@/lib/venues';

/**
 * A menu report asked for before signing in. The sign-in link usually opens in a new tab, so
 * this is kept for the whole browser (not just the tab), and whichever Shakewise tab is open
 * when the sign-in lands sends it, once.
 */
const KEY = 'shakewise.pendingReport.v1';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function savePendingReport(lines: ReportLineInput[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ lines, at: Date.now() }));
  } catch {
    // Storage blocked: the report can still be sent from the menu after signing in.
  }
}

export function hasPendingReport(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

/** Takes the waiting report (removing it, so no other tab sends it too). Null if none or too old. */
export function takePendingReport(): ReportLineInput[] | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    window.localStorage.removeItem(KEY);
    const parsed = JSON.parse(raw) as { lines?: ReportLineInput[]; at?: number };
    if (!Array.isArray(parsed.lines) || typeof parsed.at !== 'number' || Date.now() - parsed.at > MAX_AGE_MS) return null;
    return parsed.lines;
  } catch {
    return null;
  }
}

/** Sends a report to the signed-in person's own address. Resolves to that address. */
export async function sendMenuReport(accessToken: string, lines: ReportLineInput[]): Promise<string> {
  let res: Response;
  try {
    res = await fetch('/api/report/menu', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...venueHeaders() },
      body: JSON.stringify({ lines }),
    });
  } catch {
    throw new Error('No connection, so the report wasn’t sent. Check your internet and try again.');
  }
  const body = (await res.json().catch(() => ({}))) as { sentTo?: string; error?: string };
  if (!res.ok || !body.sentTo) throw new Error(body.error ?? "The report couldn't be sent just now. Try again in a minute.");
  return body.sentTo;
}
