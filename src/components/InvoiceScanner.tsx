'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney } from '@/lib/costing';
import {
  findMatch,
  matchCandidate,
  MAX_INVOICE_BYTES,
  summaryText,
  toPriceItemInput,
  type InvoiceLine,
  type InvoiceRead,
  type SaveSummary,
} from '@/lib/invoice';
import { validatePriceItem, type PriceFormat } from '@/lib/price-list';
import { useAuth } from './AuthProvider';
import { AmountInput, inputClass } from './ui';
import { usePriceList } from './usePriceList';

type Step =
  | { kind: 'pick'; error?: string }
  | { kind: 'reading' }
  | { kind: 'review'; invoice: InvoiceRead }
  | { kind: 'done'; summary: SaveSummary };

const CATEGORY_OPTIONS: { value: InvoiceLine['category']; label: string }[] = [
  { value: 'spirit', label: 'Spirit' },
  { value: 'wine', label: 'Wine' },
  { value: 'sake', label: 'Sake' },
  { value: 'beer', label: 'Beer' },
  { value: 'other', label: 'Not a drink (skip)' },
];

const COST_LABEL: Record<PriceFormat, string> = { bottle: 'Price per bottle', case: 'Price per case', keg: 'Price per keg' };

const field = inputClass.replace('w-full ', '') + ' w-full min-w-0 py-1.5 text-sm';

/** Photos are shrunk in the browser (max 2400 px, JPEG) so they upload fast and fit the 4 MB limit. */
async function prepareFile(file: File): Promise<{ blob: Blob; name: string } | { error: string }> {
  if (file.type === 'application/pdf') {
    return file.size > MAX_INVOICE_BYTES
      ? { error: 'That PDF is over 4 MB. Try a smaller one, or a photo of each page.' }
      : { blob: file, name: file.name };
  }
  if (!file.type.startsWith('image/')) return { error: 'Use a photo (JPG or PNG) or a PDF.' };
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error('no blob');
    if (blob.size > MAX_INVOICE_BYTES) return { error: 'That photo is too large. Try again a little further away.' };
    return { blob, name: 'invoice.jpg' };
  } catch {
    return { error: "That photo format can't be opened here. Try a JPG or PNG, or the PDF." };
  }
}

/** Scan an invoice: photo or PDF in, reviewed price-list updates out. Nothing saves until "Save". */
export default function InvoiceScanner({ onClose }: { onClose: () => void }) {
  const { session } = useAuth();
  const priceList = usePriceList();
  const [step, setStep] = useState<Step>({ kind: 'pick' });
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  async function read(file: File) {
    track('invoice_scan_started', { kind: file.type === 'application/pdf' ? 'pdf' : 'photo' });
    const prepared = await prepareFile(file);
    if ('error' in prepared) {
      setStep({ kind: 'pick', error: prepared.error });
      return;
    }
    setStep({ kind: 'reading' });
    const started = Date.now();
    try {
      const form = new FormData();
      form.append('file', prepared.blob, prepared.name);
      const res = await fetch('/api/invoices/read', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as InvoiceRead & { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't read that invoice. Try again.");
      if (!body.lines?.length) throw new Error("No products found on that invoice. Try a clearer photo or the PDF.");
      setLines(body.lines);
      setLineErrors({});
      setStep({ kind: 'review', invoice: body });
      track('invoice_scan_read', { lines: body.lines.length, seconds: Math.round((Date.now() - started) / 1000) });
    } catch (e) {
      // fetch() itself failing means no connection; browsers word it "Failed to fetch" or "Load failed".
      const offline = e instanceof TypeError;
      const message = offline
        ? 'No connection, so the invoice wasn’t read. Check your internet and try again.'
        : e instanceof Error
          ? e.message
          : "Couldn't read that invoice. Try again.";
      setStep({ kind: 'pick', error: message });
    }
  }

  function update(id: string, patch: Partial<InvoiceLine>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  async function save() {
    const chosen = lines.filter((l) => l.include);
    const errors: Record<string, string> = {};
    const summary: SaveSummary = { added: 0, updated: 0, failed: 0 };
    setSaving(true);
    for (const line of chosen) {
      const match = findMatch(line, priceList.items);
      const input = toPriceItemInput(line, match);
      const problem =
        line.category === 'other'
          ? 'Pick spirit, wine, sake or beer.'
          : line.cost === null
            ? 'Enter the price.'
            : line.size_ml === null
              ? 'Enter the size.'
              : validatePriceItem(input);
      if (problem) {
        errors[line.id] = problem;
        summary.failed += 1;
        continue;
      }
      try {
        await priceList.save(input);
        if (match) summary.updated += 1;
        else summary.added += 1;
      } catch (e) {
        errors[line.id] = e instanceof Error ? e.message : 'Could not save.';
        summary.failed += 1;
      }
    }
    setSaving(false);
    track('invoice_scan_saved', { added: summary.added, updated: summary.updated, failed: summary.failed });
    if (summary.failed > 0) {
      // Keep the review open with only the lines that still need fixing.
      setLines((prev) => prev.filter((l) => errors[l.id]));
      setLineErrors(errors);
      return;
    }
    setStep({ kind: 'done', summary });
  }

  const chosenCount = lines.filter((l) => l.include).length;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/80 p-2 sm:items-center sm:p-4" onClick={() => !saving && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-panel"
        data-testid="invoice-dialog"
      >
        <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6 sm:pt-6 [@media(max-height:500px)]:pt-3">
          <div>
            <h2 id="scan-title" className="font-serif text-2xl text-cream">
              Scan an invoice
            </h2>
            {/* On a phone held sideways, room goes to the invoice lines, not the description. */}
            <p className={'mt-1 text-sm text-muted ' + (step.kind === 'pick' ? '' : '[@media(max-height:500px)]:hidden')}>
              Photo or PDF of a distributor invoice. You check every line before anything is saved.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="-m-2 p-2 text-2xl leading-none text-muted hover:text-cream" aria-label="Close">
            ×
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5 sm:px-6">
          {step.kind === 'pick' && (
            <div className="flex flex-col gap-3">
              <input
                ref={fileInput}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void read(f);
                }}
                data-testid="invoice-file"
              />
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="rounded-xl border border-dashed border-brass/60 px-4 py-10 text-center text-brass hover:bg-brass/5"
                data-testid="invoice-choose"
              >
                <span className="block text-lg font-medium">Take a photo or choose a file</span>
                <span className="mt-1 block text-sm text-muted">JPG, PNG or PDF up to 4 MB. Lay the invoice flat, in good light.</span>
              </button>
              {step.error && (
                <p className="text-sm text-bad" data-testid="invoice-error">
                  {step.error}
                </p>
              )}
            </div>
          )}

          {step.kind === 'reading' && (
            <div className="flex flex-col items-center gap-3 py-12 text-center" data-testid="invoice-reading">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-brass border-t-transparent" />
              <p className="text-cream">Reading your invoice…</p>
              <p className="text-sm text-muted">This usually takes 10 to 30 seconds.</p>
            </div>
          )}

          {step.kind === 'review' && (
            <div className="flex flex-col gap-4" data-testid="invoice-review">
              <p className="text-sm text-muted">
                {[step.invoice.vendor, step.invoice.invoiceDate].filter(Boolean).join(' · ') || 'Invoice'} ·{' '}
                {lines.length} line{lines.length === 1 ? '' : 's'}. Untick anything you don&apos;t want saved.
              </p>
              <ul className="flex flex-col gap-3">
                {lines.map((line, i) => {
                  const match = findMatch(line, priceList.items);
                  const candidate = matchCandidate(line, priceList.items);
                  const priceChanged = match && line.cost !== null && Math.abs(match.cost - line.cost) >= 0.005;
                  return (
                    <li
                      key={line.id}
                      className={'rounded-xl border p-3 ' + (line.include ? 'border-line bg-ink' : 'border-line/50 bg-ink/40 opacity-70')}
                      data-testid="invoice-line"
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={line.include}
                          onChange={(e) => update(line.id, { include: e.target.checked })}
                          className="mt-2.5 h-4 w-4 accent-[#c2a061]"
                          aria-label={`Save ${line.name}`}
                          data-testid="invoice-line-include"
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <input
                            className={field}
                            value={line.name}
                            maxLength={120}
                            onChange={(e) => update(line.id, { name: e.target.value })}
                            aria-label={`Line ${i + 1} name`}
                          />
                          <div className="flex flex-wrap items-center gap-x-2 text-xs">
                            <p data-testid="invoice-line-match">
                              {line.category === 'other' ? (
                                <span className="text-muted">Not a drink. Skipped unless you pick a category.</span>
                              ) : match ? (
                                priceChanged ? (
                                  <span className="text-warn">
                                    Updates your {match.name}: {formatMoney(match.cost)} → {formatMoney(line.cost as number)}
                                  </span>
                                ) : (
                                  <span className="text-muted">Same price as your {match.name}</span>
                                )
                              ) : (
                                <span className="text-good">New bottle</span>
                              )}
                            </p>
                            {/* A similar name could be a different bottle (Jameson vs Jameson Black Barrel): you decide. */}
                            {line.category !== 'other' && match && !(candidate?.exact && candidate.item.id === match.id) && (
                              <button
                                type="button"
                                onClick={() => update(line.id, { matchId: null })}
                                className="py-1 text-brass underline-offset-2 hover:underline"
                                data-testid="invoice-line-not-match"
                              >
                                Different bottle? Save as new
                              </button>
                            )}
                            {line.category !== 'other' && !match && candidate && (
                              <button
                                type="button"
                                onClick={() => update(line.id, { matchId: candidate.item.id })}
                                className="py-1 text-brass underline-offset-2 hover:underline"
                                data-testid="invoice-line-use-match"
                              >
                                Is this your {candidate.item.name} ({formatMoney(candidate.item.cost)})? Update it instead
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <label className="flex flex-col gap-1 text-xs text-muted">
                              Category
                              <select
                                className={field}
                                value={line.category}
                                onChange={(e) => {
                                  const category = e.target.value as InvoiceLine['category'];
                                  update(line.id, {
                                    category,
                                    include: category !== 'other' && line.include,
                                    ...(category !== 'beer' ? { format: 'bottle', units_per_case: null } : {}),
                                  });
                                }}
                                aria-label={`Line ${i + 1} category`}
                              >
                                {CATEGORY_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted">
                              Type
                              <input
                                className={field}
                                value={line.type}
                                placeholder="e.g. Bourbon"
                                onChange={(e) => update(line.id, { type: e.target.value })}
                                aria-label={`Line ${i + 1} type`}
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted">
                              Size (ml{line.format === 'case' ? ', one can' : ''})
                              <AmountInput
                                className={field}
                                value={line.size_ml}
                                onValue={(n) => update(line.id, { size_ml: n })}
                                aria-label={`Line ${i + 1} size`}
                                problemTestId="invoice-line-size-problem"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted">
                              {COST_LABEL[line.format]}
                              <AmountInput
                                className={field}
                                value={line.cost}
                                onValue={(n) => update(line.id, { cost: n })}
                                aria-label={`Line ${i + 1} price`}
                                data-testid="invoice-line-price"
                                problemTestId="invoice-line-price-problem"
                              />
                            </label>
                            {line.category === 'beer' && (
                              <label className="flex flex-col gap-1 text-xs text-muted">
                                Bought as
                                <select
                                  className={field}
                                  value={line.format}
                                  onChange={(e) => {
                                    const format = e.target.value as PriceFormat;
                                    update(line.id, { format, units_per_case: format === 'case' ? (line.units_per_case ?? 24) : null });
                                  }}
                                  aria-label={`Line ${i + 1} bought as`}
                                >
                                  <option value="case">Case</option>
                                  <option value="keg">Keg</option>
                                  <option value="bottle">Single bottle</option>
                                </select>
                              </label>
                            )}
                            {line.format === 'case' && (
                              <label className="flex flex-col gap-1 text-xs text-muted">
                                Cans per case
                                <AmountInput
                                  className={field}
                                  value={line.units_per_case}
                                  onValue={(n) => update(line.id, { units_per_case: n })}
                                  aria-label={`Line ${i + 1} units per case`}
                                />
                              </label>
                            )}
                          </div>
                          {line.note && (
                            <p className="text-xs text-warn" data-testid="invoice-line-note">
                              Check: {line.note}
                            </p>
                          )}
                          {lineErrors[line.id] && (
                            <p className="text-xs text-bad" data-testid="invoice-line-error">
                              {lineErrors[line.id]}
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {step.kind === 'done' && (
            <div className="flex flex-col items-start gap-4 py-4" data-testid="invoice-done">
              <p className="text-lg text-good" data-testid="invoice-summary">
                {summaryText(step.summary)}
              </p>
              <p className="text-sm text-muted">
                Cocktails using these bottles are repriced already. Add menu prices on the Menu check-up tab.
              </p>
              <div className="flex gap-3">
                <button type="button" onClick={() => setStep({ kind: 'pick' })} className="rounded-md border border-brass px-4 py-2 text-brass">
                  Scan another
                </button>
                <button type="button" onClick={onClose} className="rounded-md bg-brass px-4 py-2 font-medium text-ink" data-testid="invoice-close">
                  Done
                </button>
              </div>
            </div>
          )}
        </div>

        {step.kind === 'review' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-6 [@media(max-height:500px)]:py-2">
            <button type="button" onClick={() => setStep({ kind: 'pick' })} disabled={saving} className="-my-1 py-1 text-sm text-muted hover:text-cream">
              Scan a different invoice
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving || chosenCount === 0}
              className="rounded-md bg-brass px-4 py-2 font-medium text-ink disabled:opacity-50"
              data-testid="invoice-save"
            >
              {saving ? 'Saving…' : `Save ${chosenCount} to my price list`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
