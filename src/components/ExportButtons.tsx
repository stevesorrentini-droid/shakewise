'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import { startCheckout } from '@/lib/checkout';
import type { Report } from '@/lib/export-report';
import { useAuth } from './AuthProvider';
import { usePlanInfo } from './usePlan';
import { billingTurnedOn, proFreeText, upgradeLabel } from '@/lib/billing';

type Format = 'pdf' | 'xlsx';

/**
 * Download as PDF or Excel: a Pro feature, free for signed-in accounts while billing is off.
 * The file is made in the browser from what's on screen, so it's instant.
 */
export default function ExportButtons({
  what,
  build,
  label = 'Download',
  hint,
}: {
  what: 'inventory' | 'menu' | 'bar-kitchen' | 'uploads';
  /** The report to write. Can wait on something (the kitchen's count, from Searwise); its error message is shown. */
  build: () => Report | Promise<Report>;
  label?: string;
  hint?: string;
}) {
  const { enabled, session, openSignIn } = useAuth();
  const { plan, trial } = usePlanInfo();
  const [busy, setBusy] = useState<Format | 'upgrade' | null>(null);
  const [note, setNote] = useState<{ kind: 'locked' | 'error'; text: string } | null>(null);

  if (!enabled) return null;
  const allowed = plan === 'beta' || plan === 'pro';

  async function exportAs(format: Format) {
    if (!session) {
      track('export_locked', { what, reason: 'signed_out' });
      setNote({ kind: 'locked', text: `Sign in to download. Exports are part of Shakewise Pro, ${proFreeText(billingTurnedOn())}.` });
      openSignIn('export');
      return;
    }
    if (plan === 'free') {
      track('export_locked', { what, reason: 'not_pro' });
      setNote({ kind: 'locked', text: 'Downloading as PDF or Excel is part of Shakewise Pro.' });
      return;
    }
    if (!allowed) return; // still checking the plan
    setBusy(format);
    setNote(null);
    let report: Report;
    try {
      report = await build();
    } catch (e) {
      setNote({ kind: 'error', text: e instanceof Error ? e.message : 'Something went wrong. Try again.' });
      setBusy(null);
      return;
    }
    try {
      const files = await import('@/lib/export-files');
      const blob = format === 'pdf' ? await files.toPdf(report) : await files.toExcel(report);
      files.download(blob, `${report.fileName}.${format}`);
      track('export_downloaded', { what, format });
    } catch (e) {
      console.error('Export failed', e);
      setNote({ kind: 'error', text: "The file couldn't be made. Try again, or try the other format." });
    } finally {
      setBusy(null);
    }
  }

  async function upgrade() {
    if (!session) return;
    setBusy('upgrade');
    try {
      await startCheckout(session.access_token, `export_${what}`);
    } catch (e) {
      setNote({ kind: 'error', text: e instanceof Error ? e.message : 'Something went wrong. Try again.' });
      setBusy(null);
    }
  }

  // The bar + kitchen buttons get their own names, so both rows can be on one page.
  const ids =
    what === 'bar-kitchen'
      ? { pdf: 'export-both-pdf', xlsx: 'export-both-xlsx' }
      : what === 'uploads'
        ? { pdf: 'export-uploads-pdf', xlsx: 'export-uploads-xlsx' }
        : { pdf: 'export-pdf', xlsx: 'export-xlsx' };
  const button =
    'rounded-full border border-brass px-3 py-1.5 text-sm text-brass hover:bg-brass/10 disabled:opacity-60';

  return (
    <div className="flex flex-col gap-2" data-testid={`export-${what}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">{label}</span>
        <button type="button" onClick={() => void exportAs('pdf')} disabled={busy !== null} className={button} data-testid={ids.pdf}>
          {busy === 'pdf' ? 'Making PDF…' : 'PDF'}
        </button>
        <button type="button" onClick={() => void exportAs('xlsx')} disabled={busy !== null} className={button} data-testid={ids.xlsx}>
          {busy === 'xlsx' ? 'Making Excel…' : 'Excel'}
        </button>
        {!allowed && <span className="text-[10px] uppercase tracking-wider text-brass">Pro</span>}
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </div>
      {note && (
        <div className="flex flex-wrap items-center gap-3" role="status">
          <p className={'text-sm ' + (note.kind === 'error' ? 'text-bad' : 'text-warn')} data-testid="export-note">
            {note.text}
          </p>
          {note.kind === 'locked' && plan === 'free' && (
            <button
              type="button"
              onClick={() => void upgrade()}
              disabled={busy === 'upgrade'}
              className="rounded-md bg-brass px-3 py-1.5 text-sm font-medium text-ink disabled:opacity-60"
              data-testid="export-upgrade"
            >
              {busy === 'upgrade' ? 'Opening checkout…' : upgradeLabel(trial)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
