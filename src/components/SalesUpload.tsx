'use client';

import { useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { importFileKind } from '@/lib/bottle-import';
import { cleanSalesRead, soldByDrink, type Drink, type SalesReportLine } from '@/lib/sales-report';
import { spreadsheetText } from '@/lib/spreadsheet-text';
import { useAuth } from './AuthProvider';
import { useVenue } from './VenueProvider';
import { venueHeaders } from '@/lib/venues';
import { reportLabel } from '@/lib/sales-periods';
import { getSupabase } from '@/lib/supabase';
import { logUpload, salesUpload } from '@/lib/upload-history';
import { historyChanged } from '@/lib/history-events';
import PourLoader from './PourLoader';

type Step =
  | { kind: 'idle'; error?: string }
  | { kind: 'reading' }
  | { kind: 'review'; lines: SalesReportLine[]; from: string; to: string; fileName: string };

/** The dates a report covers, as yyyy-mm-dd ('' when none were printed on it). */
export type ReportDates = { from: string; to: string };

const field = 'rounded-md border border-line bg-raised px-2 py-1.5 text-cream focus:border-brass focus:outline-none';

/**
 * Upload the POS sales report (product mix) instead of typing drinks sold: the AI reads it and
 * matches items to your drinks, you check every match, then "Drinks sold" is filled in.
 */
export default function SalesUpload({
  drinks,
  onApply,
  applyLabel,
}: {
  /** With each drink's price, when known, so the Invoices & sales tab shows what the report brought in. */
  drinks: (Drink & { price?: number | null })[];
  onApply: (sold: Record<string, number>, dates: ReportDates) => void;
  /** What the button does with the checked lines (default: fill in Drinks sold below). */
  applyLabel?: (drinks: number) => string;
}) {
  const { session } = useAuth();
  const venueId = useVenue().venue?.id ?? null;
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const input = useRef<HTMLInputElement>(null);
  const byKey = new Map(drinks.map((d) => [d.key, d]));

  async function read(file: File) {
    const kind = importFileKind(file);
    if (kind === 'unsupported' || kind === 'old-excel') {
      setStep({ kind: 'idle', error: 'Use the report exported as Excel (.xlsx), CSV or PDF, or a photo of it.' });
      return;
    }
    setStep({ kind: 'reading' });
    const form = new FormData();
    form.append('drinks', JSON.stringify(drinks.map(({ key, name, detail }) => ({ key, name, detail }))));
    if (kind === 'xlsx' || kind === 'csv') {
      const text = await spreadsheetText(file, kind, 'That report looks empty.');
      if (typeof text !== 'string') {
        setStep({ kind: 'idle', error: text.error });
        return;
      }
      form.append('text', text);
    } else {
      form.append('file', file, file.name);
    }
    const started = Date.now();
    try {
      const res = await fetch('/api/sales/read', { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token ?? ''}`, ...venueHeaders() }, body: form });
      const body = (await res.json().catch(() => ({}))) as { lines?: unknown; from?: unknown; to?: unknown; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't read that report. Try again.");
      // The server checked the matches; checking again here costs nothing.
      const lines = cleanSalesRead({ lines: body.lines }, drinks);
      if (lines.length === 0) throw new Error('No drinks found in that report. Check it shows quantities sold, or type them in below.');
      const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
      setStep({ kind: 'review', lines, from: day(body.from), to: day(body.to) || day(body.from), fileName: file.name });
      track('sales_report_read', { lines: lines.length, matched: lines.filter((l) => l.match).length, seconds: Math.round((Date.now() - started) / 1000) });
    } catch (e) {
      const offline = e instanceof TypeError;
      setStep({ kind: 'idle', error: offline ? 'No connection, so the report wasn’t read. Try again.' : e instanceof Error ? e.message : 'Try again.' });
    }
  }

  function update(id: string, patch: Partial<SalesReportLine>) {
    if (step.kind !== 'review') return;
    setStep({ ...step, lines: step.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  }

  function apply() {
    if (step.kind !== 'review') return;
    const sold = soldByDrink(step.lines);
    onApply(sold, { from: step.from, to: step.to });
    track('sales_report_applied', { drinks: Object.keys(sold).length });
    void fileReport(sold, step.from, step.to, step.fileName);
    setStep({ kind: 'idle' });
  }

  /** Files the report under its dates on the Invoices & sales tab. Never in the way of the count. */
  async function fileReport(sold: Record<string, number>, from: string, to: string, fileName: string) {
    const db = getSupabase();
    if (!db || !venueId || Object.keys(sold).length === 0) return;
    try {
      await logUpload(db, venueId, salesUpload(sold, drinks, { from, to }, fileName));
      track('sales_report_filed', { drinks: Object.keys(sold).length, dated: Boolean(to || from) });
      historyChanged();
    } catch {
      // Drinks sold are filled in either way; only the tab misses this one.
    }
  }

  if (step.kind === 'review') {
    const matched = step.lines.filter((l) => l.match);
    const totals = soldByDrink(step.lines);
    return (
      <div className="mt-3 flex flex-col gap-3 rounded-lg border border-brass/40 p-3" data-testid="sales-review">
        <p className="text-sm text-cream" data-testid="sales-review-summary">
          {step.lines.length} item{step.lines.length === 1 ? '' : 's'} on the report, {matched.length} matched to your drinks. Check each match; anything
          left as “Not one of mine” is skipped.
        </p>
        <p className="text-xs text-muted" data-testid="sales-review-dates">
          {step.from ? `The report covers ${reportLabel(step.from, step.to)}.` : 'No dates found on the report.'}
        </p>
        <ul className="flex flex-col gap-2">
          {step.lines.map((l, i) => (
            <li key={l.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_80px_minmax(0,1fr)] sm:items-center" data-testid="sales-review-line">
              <div className="min-w-0">
                <p className="truncate text-sm text-cream" data-testid="sales-review-name">
                  {l.name}
                </p>
                {l.note && <p className="text-xs text-warn">Check: {l.note}</p>}
              </div>
              <input
                className={field + ' w-full text-right tabular-nums'}
                inputMode="numeric"
                value={String(l.sold)}
                onChange={(e) => update(l.id, { sold: Number(e.target.value.replace(/[^\d]/g, '')) || 0 })}
                aria-label={`Report line ${i + 1} sold`}
                data-testid="sales-review-sold"
              />
              <select
                className={field + ' w-full min-w-0'}
                value={l.match ?? ''}
                onChange={(e) => update(l.id, { match: e.target.value || null })}
                aria-label={`Report line ${i + 1} is`}
                data-testid="sales-review-match"
              >
                <option value="">Not one of mine</option>
                {drinks.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.name} · {d.detail}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={apply} className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink" data-testid="sales-review-apply">
            {applyLabel
              ? applyLabel(Object.keys(totals).length)
              : `Fill in ${Object.keys(totals).length} drink${Object.keys(totals).length === 1 ? '' : 's'} sold`}
          </button>
          <button type="button" onClick={() => setStep({ kind: 'idle' })} className="-my-1 py-1 text-sm text-muted hover:text-cream">
            Cancel
          </button>
          {!applyLabel && <p className="text-xs text-muted">This replaces what&apos;s typed below. Then save.</p>}
        </div>
        {Object.keys(totals).length > 0 && (
          <p className="text-xs text-muted" data-testid="sales-review-totals">
            {Object.entries(totals)
              .map(([key, n]) => `${byKey.get(key)?.name ?? key}: ${n}`)
              .join(' · ')}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-1">
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv,.tsv,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void read(f);
        }}
        data-testid="sales-upload-file"
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={step.kind === 'reading'}
        className="w-fit rounded-md border border-brass px-3 py-2 text-sm text-brass hover:bg-brass/10 disabled:opacity-60"
        data-testid="sales-upload"
      >
        {step.kind === 'reading' ? 'Reading your report…' : 'Upload your POS sales report'}
      </button>
      {step.kind === 'reading' && <PourLoader size="sm" label="Reading your report…" hint="Usually under a minute." testId="sales-reading" />}
      <p className="text-xs text-muted">The product mix (item sales) report from Toast, Square or any POS, for the same dates: Excel, CSV, PDF or a photo.</p>
      {step.kind === 'idle' && step.error && (
        <p className="text-sm text-bad" data-testid="sales-upload-error">
          {step.error}
        </p>
      )}
    </div>
  );
}
