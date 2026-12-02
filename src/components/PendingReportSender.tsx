'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { sendMenuReport, takePendingReport } from '@/lib/pending-report';
import { useAuth } from './AuthProvider';

/**
 * Sends a menu report that was asked for before signing in, as soon as the sign-in lands
 * (in this tab or another), and says where it went.
 */
export default function PendingReportSender() {
  const { session } = useAuth();
  const token = session?.access_token ?? null;
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const run = async () => {
      const lines = takePendingReport();
      if (!lines) return;
      try {
        const to = await sendMenuReport(token, lines);
        track('menu_report_sent', { lines: lines.length, queued: true });
        if (!cancelled) setStatus({ ok: true, text: `Your menu report is on its way to ${to}.` });
      } catch (e) {
        if (!cancelled) setStatus({ ok: false, text: e instanceof Error ? e.message : "The report couldn't be sent." });
      }
    };
    // One tab at a time, so two open tabs can't both send it.
    if (typeof navigator !== 'undefined' && navigator.locks) void navigator.locks.request('shakewise-pending-report', run);
    else void run();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!status) return null;
  return (
    <div className="-mb-4 flex items-start justify-between gap-3 rounded-md border border-line px-3 py-2 text-sm">
      <p className={status.ok ? 'text-good' : 'text-bad'} data-testid="report-status" role="status">
        {status.text}
      </p>
      <button type="button" onClick={() => setStatus(null)} className="-m-1 p-1 text-muted hover:text-cream" aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
