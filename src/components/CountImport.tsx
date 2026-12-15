'use client';

import { useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { importFileKind, OLD_EXCEL_MESSAGE } from '@/lib/bottle-import';
import { MAX_INVOICE_BYTES } from '@/lib/invoice';
import { spreadsheetText } from '@/lib/spreadsheet-text';
import { uploadBigFile } from '@/lib/upload-client';
import { venueHeaders } from '@/lib/venues';
import { amountLabel, cleanVoiceRead, voiceTotals, type VoiceItem, type VoiceLine, type VoiceTotal } from '@/lib/voice-count';
import { useAuth } from './AuthProvider';
import { prepareFile } from './InvoiceScanner';
import PourLoader from './PourLoader';

type Step = { kind: 'idle'; error?: string } | { kind: 'reading' } | { kind: 'review'; lines: VoiceLine[]; date: string };

const field = 'rounded-md border border-line bg-raised px-2 py-1.5 text-sm text-cream focus:border-brass focus:outline-none';

/**
 * Upload a count the bar already has (Excel, CSV, PDF or a photo of the sheet): each bottle and its
 * amount is read and matched to the price list, checked here, then opened on the count sheet to
 * review and save, under the date it was taken.
 */
export default function CountImport({
  items,
  today,
  onApply,
  onClose,
}: {
  items: VoiceItem[];
  /** yyyy-mm-dd, for a sheet with no date on it. */
  today: string;
  onApply: (totals: VoiceTotal[], date: string) => void;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const input = useRef<HTMLInputElement>(null);
  const byId = new Map(items.map((i) => [i.id, i]));

  async function read(file: File) {
    const kind = importFileKind(file);
    if (kind === 'old-excel') return setStep({ kind: 'idle', error: OLD_EXCEL_MESSAGE });
    if (kind === 'unsupported') return setStep({ kind: 'idle', error: 'Use an Excel file (.xlsx), a CSV, a PDF, or a photo of the count sheet.' });
    setStep({ kind: 'reading' });
    const form = new FormData();
    try {
      if (kind === 'xlsx' || kind === 'csv') {
        const text = await spreadsheetText(file, kind, 'That file looks empty. Check it has your count in it.');
        if (typeof text !== 'string') return setStep({ kind: 'idle', error: text.error });
        form.append('text', text);
      } else {
        const prepared = await prepareFile(file, 'invoice');
        if ('error' in prepared) return setStep({ kind: 'idle', error: prepared.error });
        if (prepared.blob.size > MAX_INVOICE_BYTES) form.append('upload', await uploadBigFile(prepared.blob, session?.user.id ?? ''));
        else form.append('file', prepared.blob, prepared.name);
      }
      const res = await fetch('/api/inventory/import', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session?.access_token ?? ''}`, ...venueHeaders() },
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as { lines?: unknown[]; date?: unknown; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't read that count. Try again.");
      // The server checked the matches; checking again here costs nothing.
      const lines = cleanVoiceRead({ lines: (body.lines ?? []).map(fromServer) }, items);
      if (lines.length === 0) throw new Error('No bottles with amounts found in that file.');
      const date = typeof body.date === 'string' && body.date ? body.date : today;
      setStep({ kind: 'review', lines, date });
      track('inventory_count_imported', { lines: lines.length, matched: lines.filter((l) => l.itemId).length, kind });
    } catch (e) {
      const offline = e instanceof TypeError;
      setStep({ kind: 'idle', error: offline ? 'No connection, so the count wasn’t read. Try again.' : e instanceof Error ? e.message : 'Try again.' });
    }
  }

  if (step.kind === 'review') {
    const totals = voiceTotals(step.lines, items);
    const unmatched = step.lines.filter((l) => !l.itemId).length;
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-4" data-testid="count-import-review">
        <p className="text-sm text-cream" data-testid="count-import-summary">
          Found {step.lines.length} bottle{step.lines.length === 1 ? '' : 's'}
          {unmatched > 0 ? `, ${unmatched} not matched to your list` : ''}. Check each one; anything left as “Not on my list” is skipped.
        </p>
        <label className="flex w-fit flex-col gap-1 text-xs text-muted">
          Counted on
          <input
            type="date"
            className={field}
            value={step.date}
            max={today}
            onChange={(e) => setStep({ ...step, date: e.target.value })}
            data-testid="count-import-date"
          />
        </label>
        <ul className="flex flex-col gap-2">
          {step.lines.map((l, i) => {
            const item = l.itemId ? byId.get(l.itemId) : undefined;
            return (
              <li key={l.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center" data-testid="count-import-line">
                <div className="min-w-0">
                  <p className="text-sm text-cream">{l.heard}</p>
                  <p className="text-xs text-muted" data-testid="count-import-amount">
                    {amountLabel(item ?? { format: 'bottle', unitsPerCase: null }, l.full, l.partial)}
                  </p>
                  {l.note && <p className="text-xs text-warn">Check: {l.note}</p>}
                </div>
                <select
                  className={field + ' w-full min-w-0'}
                  value={l.itemId ?? ''}
                  onChange={(e) => setStep({ ...step, lines: step.lines.map((x) => (x.id === l.id ? { ...x, itemId: e.target.value || null } : x)) })}
                  aria-label={`Line ${i + 1} is`}
                  data-testid="count-import-match"
                >
                  <option value="">Not on my list</option>
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onApply(totals, step.date || today)}
            disabled={totals.length === 0 || !step.date}
            className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
            data-testid="count-import-apply"
          >
            Open {totals.length} bottle{totals.length === 1 ? '' : 's'} on the count sheet
          </button>
          <button type="button" onClick={() => setStep({ kind: 'idle' })} className="-my-1 py-1 text-sm text-muted hover:text-cream">
            Back
          </button>
          <p className="text-xs text-muted">Nothing is added to your counts until you tap Save count on the sheet.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-4" data-testid="count-import">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-serif text-2xl text-cream">Upload an existing count</p>
          <p className="mt-1 text-sm text-muted">
            The last count you did somewhere else: an Excel or CSV export, a PDF, or a photo of the sheet. Each bottle and its amount is
            matched to your list, you check it, and it opens on the count sheet under the date it was taken.
          </p>
        </div>
        <button type="button" onClick={onClose} className="-m-2 p-2 text-2xl leading-none text-muted hover:text-cream" aria-label="Close" data-testid="count-import-close">
          ×
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv,.tsv,.xls,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void read(f);
        }}
        data-testid="count-import-file"
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={step.kind === 'reading'}
        className="w-fit rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
        data-testid="count-import-choose"
      >
        {step.kind === 'reading' ? 'Reading your count…' : 'Choose a file'}
      </button>
      {step.kind === 'reading' && <PourLoader size="sm" label="Reading your count…" hint="This usually takes 20 to 60 seconds." testId="count-import-reading" />}
      {step.kind === 'idle' && step.error && (
        <p className="text-sm text-bad" data-testid="count-import-error">
          {step.error}
        </p>
      )}
    </div>
  );
}

/** The server sends checked lines ({heard, itemId, full, partial, note}); put them back in the AI's shape to check again. */
function fromServer(l: unknown) {
  const x = (l ?? {}) as Record<string, unknown>;
  return { heard: x.heard, match: x.itemId ?? '', full: x.full, open: x.partial, note: x.note };
}
