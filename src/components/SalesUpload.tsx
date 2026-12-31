'use client';

import { useEffect, useRef, useState } from 'react';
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
import { loadToastConnection, toastHeaders, toastLocationLabel, type ToastConnection } from '@/lib/toast-connection';

type Step =
  | { kind: 'idle'; error?: string }
  | { kind: 'reading'; from?: 'toast' }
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
  defaultDates,
}: {
  /** With each drink's price, when known, so the Invoices & sales tab shows what the report brought in. */
  drinks: (Drink & { price?: number | null })[];
  onApply: (sold: Record<string, number>, dates: ReportDates) => void;
  /** What the button does with the checked lines (default: fill in Drinks sold below). */
  applyLabel?: (drinks: number) => string;
  /** The business days to pull from Toast unless changed (yyyy-mm-dd), e.g. the count's period. */
  defaultDates?: ReportDates;
}) {
  const { session } = useAuth();
  const venueId = useVenue().venue?.id ?? null;
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const input = useRef<HTMLInputElement>(null);
  const byKey = new Map(drinks.map((d) => [d.key, d]));
  const [toast, setToast] = useState<ToastConnection | null>(null);
  const [toastDates, setToastDates] = useState<ReportDates>(() => defaultDates ?? lastWeek());

  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId) return;
    let live = true;
    void loadToastConnection(db, venueId).then((c) => live && setToast(c));
    return () => {
      live = false;
    };
  }, [venueId]);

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
    await readForm(form, file.name);
  }

  /** Pull from Toast: the items sold over the chosen business days, then the same reader and review. */
  async function pullFromToast() {
    if (!session || !venueId) return;
    const { from, to } = toastDates;
    setStep({ kind: 'reading', from: 'toast' });
    try {
      const res = await fetch('/api/toast/sales', { method: 'POST', headers: toastHeaders(session.access_token, venueId), body: JSON.stringify({ from, to }) });
      const body = (await res.json().catch(() => ({}))) as { text?: string; items?: unknown[]; orders?: number; days?: number; error?: string };
      if (!res.ok || typeof body.text !== 'string') {
        track('toast_pull_failed', { status: res.status });
        throw new Error(body.error ?? "Couldn't pull sales from Toast. Try again.");
      }
      track('toast_sales_pulled', { days: body.days ?? 0, items: body.items?.length ?? 0, orders: body.orders ?? 0 });
      if (!body.items?.length) throw new Error(`Toast has no items sold from ${reportLabel(from, to)}. Check the dates.`);
      const form = new FormData();
      form.append('drinks', JSON.stringify(drinks.map(({ key, name, detail }) => ({ key, name, detail }))));
      form.append('text', body.text);
      await readForm(form, `Toast sales ${from} to ${to}`, { from, to });
    } catch (e) {
      const offline = e instanceof TypeError;
      setStep({ kind: 'idle', error: offline ? 'No connection, so nothing was pulled. Try again.' : e instanceof Error ? e.message : 'Try again.' });
    }
  }

  /** Reads a report (a file, or its text) and opens the review. `dates` wins over any found on it. */
  async function readForm(form: FormData, fileName: string, dates?: ReportDates) {
    if (step.kind !== 'reading') setStep({ kind: 'reading' });
    const started = Date.now();
    try {
      const res = await fetch('/api/sales/read', { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token ?? ''}`, ...venueHeaders() }, body: form });
      const body = (await res.json().catch(() => ({}))) as { lines?: unknown; from?: unknown; to?: unknown; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't read that report. Try again.");
      // The server checked the matches; checking again here costs nothing.
      const lines = cleanSalesRead({ lines: body.lines }, drinks);
      if (lines.length === 0) throw new Error('No drinks found in that report. Check it shows quantities sold, or type them in below.');
      const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
      setStep(
        dates
          ? { kind: 'review', lines, from: dates.from, to: dates.to, fileName }
          : { kind: 'review', lines, from: day(body.from), to: day(body.to) || day(body.from), fileName },
      );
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
        {step.kind === 'reading' && !step.from ? 'Reading your report…' : 'Upload your POS sales report'}
      </button>
      {step.kind === 'reading' && (
        <PourLoader
          size="sm"
          label={step.from === 'toast' ? 'Pulling sales from Toast…' : 'Reading your report…'}
          hint={step.from === 'toast' ? 'A day at a time, then matched to your drinks. Up to a couple of minutes.' : 'Usually under a minute.'}
          testId="sales-reading"
        />
      )}
      <p className="text-xs text-muted">The product mix (item sales) report from Toast, Square or any POS, for the same dates: Excel, CSV, PDF or a photo.</p>
      {toast && step.kind !== 'reading' && (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-line p-3" data-testid="toast-pull">
          <p className="text-sm text-cream">
            Or pull it from Toast <span className="text-xs text-muted">({toastLocationLabel(toast)})</span>
          </p>
          <div className="flex flex-wrap items-end gap-2 text-xs text-muted">
            <label className="flex flex-col gap-1">
              First business day
              <input
                type="date"
                className={field}
                value={toastDates.from}
                max={toastDates.to}
                onChange={(e) => setToastDates({ ...toastDates, from: e.target.value })}
                data-testid="toast-pull-from"
              />
            </label>
            <label className="flex flex-col gap-1">
              Last business day
              <input
                type="date"
                className={field}
                value={toastDates.to}
                min={toastDates.from}
                onChange={(e) => setToastDates({ ...toastDates, to: e.target.value })}
                data-testid="toast-pull-to"
              />
            </label>
            <button
              type="button"
              onClick={() => void pullFromToast()}
              disabled={!toastDates.from || !toastDates.to}
              className="rounded-md border border-brass px-3 py-2 text-sm text-brass hover:bg-brass/10 disabled:opacity-50"
              data-testid="toast-pull-go"
            >
              Pull from Toast
            </button>
          </div>
        </div>
      )}
      {step.kind === 'idle' && step.error && (
        <p className="text-sm text-bad" data-testid="sales-upload-error">
          {step.error}
        </p>
      )}
    </div>
  );
}

/** The last seven business days, ending yesterday (yyyy-mm-dd, local time). */
function lastWeek(): ReportDates {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const to = new Date();
  to.setDate(to.getDate() - 1);
  const from = new Date(to);
  from.setDate(from.getDate() - 6);
  return { from: iso(from), to: iso(to) };
}
