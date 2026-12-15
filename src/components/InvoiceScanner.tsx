'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import {
  importFileKind,
  MAX_IMPORT_ROWS,
  NEEDS_PRO_IMPORT_MESSAGE,
  OLD_EXCEL_MESSAGE,
  parseGoogleLink,
  ROWS_PER_PART,
  UNSUPPORTED_FILE_MESSAGE,
} from '@/lib/bottle-import';
import { startCheckout } from '@/lib/checkout';
import { listAccountCocktails, withoutExample, type SavedCocktail } from '@/lib/cocktails';
import { applyUpdates, priceRiseReport, type PriceAlertReport } from '@/lib/price-alerts';
import { getSupabase } from '@/lib/supabase';
import { receivedAtFor, recordDeliveries } from '@/lib/deliveries';
import { historyChanged } from '@/lib/history-events';
import { dayLabel, dayOf, invoiceDay, invoiceUpload, logUpload } from '@/lib/upload-history';
import { spreadsheetText } from '@/lib/spreadsheet-text';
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
import { KEG_OPTIONS } from '@/lib/bottle-types';
import { validatePriceItem, type PriceFormat, type PriceItem } from '@/lib/price-list';
import { useAuth } from './AuthProvider';
import { AmountInput, inputClass } from './ui';
import PriceAlerts from './PriceAlerts';
import SignInForm from './SignInForm';
import { usePlanInfo } from './usePlan';
import { upgradeLabel } from '@/lib/billing';
import { usePriceList } from './usePriceList';
import { useVenue } from './VenueProvider';
import { venueHeaders } from '@/lib/venues';
import { sampleFor, sampleSummaryText, type Sample, type SampleLine } from '@/lib/sample-invoice';
import { MAX_UPLOAD_BYTES } from '@/lib/uploads';
import { uploadBigFile } from '@/lib/upload-client';
import PourLoader from './PourLoader';

type Mode = 'invoice' | 'import';

/** What the import route adds to a read: rows past the limit, and parts the AI couldn't read. */
type ReadExtras = { skippedRows?: number; unreadParts?: number };

type Step =
  | { kind: 'pick'; error?: string; needsPro?: boolean }
  | { kind: 'reading'; spreadsheet?: boolean; uploading?: boolean }
  | { kind: 'review'; invoice: InvoiceRead; label: string; extras: ReadExtras }
  | {
      kind: 'done';
      summary: SaveSummary;
      report: PriceAlertReport | null;
      cocktails: SavedCocktail[];
      /** Bottles whose delivered quantity was logged for the next inventory count. */
      delivered: number;
      deliveryError: string | null;
      /** The built-in sample: nothing was saved. */
      sample: boolean;
    };

/** The unit a line's Received is counted in, the same as inventory counts. */
const RECEIVED_UNIT: Record<PriceFormat, string> = { bottle: 'bottles', keg: 'kegs', case: 'cases' };

const COPY: Record<
  Mode,
  { title: string; intro: string; reading: string; readingTime: string; empty: string; again: string; different: string; failed: string; endpoint: string }
> = {
  invoice: {
    title: 'Scan an invoice',
    intro: 'Photo or PDF of a distributor invoice. You check every line before anything is saved.',
    reading: 'Reading your invoice…',
    readingTime: 'This usually takes 10 to 30 seconds.',
    empty: 'No products found on that invoice. Try a clearer photo or the PDF.',
    again: 'Scan another',
    different: 'Scan a different invoice',
    failed: "Couldn't read that invoice. Try again.",
    endpoint: '/api/invoices/read',
  },
  import: {
    title: 'Import your bottle list',
    intro:
      'Upload the inventory sheet or bottle list you already keep. Shakewise fills in each bottle’s category, type, size and cost, and you check every one before anything is saved.',
    reading: 'Reading your bottle list…',
    readingTime: 'Short lists take about 30 seconds; long ones up to two minutes.',
    empty: 'No bottles found in that file. Check it lists your bottles, or try the Excel or CSV version.',
    again: 'Import another list',
    different: 'Choose a different file',
    failed: "Couldn't read that file. Try again.",
    endpoint: '/api/bottles/import',
  },
};

/** Words for trying the built-in sample, before signing in or upgrading. */
const SAMPLE_COPY: Record<Mode, { offer: string; detail: string; button: string; banner: string; own: string }> = {
  invoice: {
    offer: 'See it work on a sample invoice first.',
    detail: 'A distributor invoice for a demo bar: new prices, a price rise or two, and the drinks they push over target. No account needed.',
    button: 'Try a sample invoice',
    banner: 'This is what a scan gives you, from a sample invoice. Change anything you like: nothing is saved.',
    own: 'Scan your own invoice',
  },
  import: {
    offer: 'See it work on a sample bottle list first.',
    detail: 'A messy bar sheet, turned into bottles with category, type, size and cost. No account needed.',
    button: 'Try a sample list',
    banner: 'This is what an import gives you, from a messy sample sheet. Change anything you like: nothing is saved.',
    own: 'Import your own list',
  },
};

/** Why a line can't be saved, or null when it can. */
function lineProblem(line: InvoiceLine, input: ReturnType<typeof toPriceItemInput>): string | null {
  return line.category === 'other'
    ? 'Pick spirit, wine, sake or beer.'
    : line.cost === null
      ? 'Enter the price.'
      : line.size_ml === null
        ? 'Enter the size.'
        : validatePriceItem(input);
}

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
export async function prepareFile(file: File, mode: Mode): Promise<{ blob: Blob; name: string } | { error: string }> {
  if (file.type === 'application/pdf') {
    // Up to 4 MB goes with the request; bigger ones (up to 20 MB) go through Storage first (read()).
    const limit = MAX_UPLOAD_BYTES / 1024 / 1024;
    const tooBig =
      mode === 'import'
        ? `That PDF is over ${limit} MB. Upload the Excel or CSV version instead.`
        : `That PDF is over ${limit} MB. Try fewer pages, or a photo of each page.`;
    return file.size > MAX_UPLOAD_BYTES ? { error: tooBig } : { blob: file, name: file.name };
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
    return { blob, name: mode === 'import' ? 'bottle-list.jpg' : 'invoice.jpg' };
  } catch {
    return { error: "That photo format can't be opened here. Try a JPG or PNG, or the PDF." };
  }
}

/**
 * Scan an invoice (photo or PDF), or, with mode="import", import a bar's own bottle list
 * (Excel, CSV, PDF, photo or a Google Sheets/Docs link). Either way you review every line
 * before anything is saved to the price list. Importing is a Pro feature.
 */
/** A scan being checked, kept on this device so closing the box (or tapping outside it) loses nothing. */
type KeptReview = { invoice: InvoiceRead; label: string; extras: ReadExtras; lines: InvoiceLine[] };
const reviewKey = (mode: Mode, venueId: string | null) => `shakewise.scanReview.v1:${mode}:${venueId ?? 'none'}`;

function loadReview(mode: Mode, venueId: string | null): KeptReview | null {
  try {
    const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(reviewKey(mode, venueId));
    const kept = raw ? (JSON.parse(raw) as KeptReview) : null;
    return kept && Array.isArray(kept.lines) && kept.lines.length > 0 && kept.invoice ? kept : null;
  } catch {
    return null;
  }
}

function keepReview(mode: Mode, venueId: string | null, kept: KeptReview | null) {
  try {
    if (kept) window.localStorage.setItem(reviewKey(mode, venueId), JSON.stringify(kept));
    else window.localStorage.removeItem(reviewKey(mode, venueId));
  } catch {
    // Storage blocked: the review still works until the box closes.
  }
}

export default function InvoiceScanner({ onClose, mode = 'invoice' }: { onClose: () => void; mode?: Mode }) {
  const { session, enabled } = useAuth();
  const venueId = useVenue().venue?.id ?? null;
  const priceList = usePriceList();
  const { plan, trial } = usePlanInfo();
  const copy = COPY[mode];
  const t = (id: string) => `${mode}-${id}`;
  // A scan that was being checked when the box last closed opens right where it was.
  const [kept] = useState(() => (session ? loadReview(mode, venueId) : null));
  const [step, setStep] = useState<Step>(() =>
    kept ? { kind: 'review', invoice: kept.invoice, label: kept.label, extras: kept.extras } : { kind: 'pick' },
  );
  const [resumed, setResumed] = useState(Boolean(kept));
  const [link, setLink] = useState('');
  const [upgrading, setUpgrading] = useState(false);
  const locked = mode === 'import' && plan === 'free';
  // Signed out, the dialog still opens (a tap that seems to do nothing loses people): it asks for an email first.
  const signedOut = !session;
  const [lines, setLines] = useState<InvoiceLine[]>(() => kept?.lines ?? []);
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // Trying the built-in sample: lines match against the sample bar, and nothing is saved.
  const [sample, setSample] = useState<Sample | null>(null);
  const matchList = sample ? sample.before : priceList.items;
  const fileInput = useRef<HTMLInputElement>(null);
  // Lines of this invoice saved so far (a save can take two goes when a line needs fixing), for
  // the Invoices & sales tab once the whole invoice is in.
  const savedLines = useRef<InvoiceLine[]>([]);
  // This invoice's id on Invoices & sales, chosen up front so its deliveries carry it: fixing the
  // invoice's date there later moves what it brought in to that date too.
  const uploadId = useRef<string>(newId());

  // Every change while checking is kept on this device (never for the sample), so nothing is lost.
  useEffect(() => {
    if (sample) return;
    if (step.kind === 'review') keepReview(mode, venueId, { invoice: step.invoice, label: step.label, extras: step.extras, lines });
    else if (step.kind === 'done') keepReview(mode, venueId, null);
  }, [step, lines, sample, mode, venueId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  async function read(input: { file: File } | { url: string }) {
    savedLines.current = [];
    uploadId.current = newId();
    const form = new FormData();
    let label: string;
    if ('url' in input) {
      const parsed = parseGoogleLink(input.url);
      if ('error' in parsed) {
        setStep({ kind: 'pick', error: parsed.error });
        return;
      }
      track('bottle_import_started', { kind: 'google' });
      form.append('url', input.url.trim());
      label = parsed.kind === 'doc' ? 'Your Google Doc' : 'Your Google Sheet';
    } else {
      const { file } = input;
      label = file.name;
      const kind = mode === 'import' ? importFileKind(file) : file.type === 'application/pdf' ? 'pdf' : 'image';
      if (mode === 'invoice') track('invoice_scan_started', { kind: kind === 'pdf' ? 'pdf' : 'photo' });
      if (kind === 'unsupported' || kind === 'old-excel') {
        setStep({ kind: 'pick', error: kind === 'old-excel' ? OLD_EXCEL_MESSAGE : UNSUPPORTED_FILE_MESSAGE });
        return;
      }
      if (mode === 'import') track('bottle_import_started', { kind: kind === 'image' ? 'photo' : kind });
      if (kind === 'xlsx' || kind === 'csv') {
        setStep({ kind: 'reading', spreadsheet: true });
        const text = await spreadsheetText(file, kind);
        if (typeof text !== 'string') {
          setStep({ kind: 'pick', error: text.error });
          return;
        }
        form.append('text', text);
        form.append('name', file.name);
      } else {
        const prepared = await prepareFile(file, mode);
        if ('error' in prepared) {
          setStep({ kind: 'pick', error: prepared.error });
          return;
        }
        if (prepared.blob.size > MAX_INVOICE_BYTES) {
          // Too big to send with the request (Vercel takes about 4.5 MB): straight to Storage instead.
          setStep({ kind: 'reading', uploading: true });
          try {
            form.append('upload', await uploadBigFile(prepared.blob, session?.user.id ?? ''));
          } catch (e) {
            setStep({ kind: 'pick', error: e instanceof Error ? e.message : copy.failed });
            return;
          }
        } else {
          form.append('file', prepared.blob, prepared.name);
        }
      }
    }
    setStep({ kind: 'reading' });
    const started = Date.now();
    try {
      const res = await fetch(copy.endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session?.access_token ?? ''}`, ...venueHeaders() },
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as InvoiceRead & ReadExtras & { error?: string };
      if (res.status === 402) {
        setStep({ kind: 'pick', error: body.error ?? 'This is part of Shakewise Pro.', needsPro: true });
        return;
      }
      if (!res.ok) throw new Error(body.error ?? copy.failed);
      if (!body.lines?.length) throw new Error(copy.empty);
      setLines(body.lines);
      setLineErrors({});
      setStep({
        kind: 'review',
        invoice: body,
        label,
        extras: { skippedRows: body.skippedRows ?? 0, unreadParts: body.unreadParts ?? 0 },
      });
      const seconds = Math.round((Date.now() - started) / 1000);
      if (mode === 'import') track('bottle_import_read', { lines: body.lines.length, seconds });
      else track('invoice_scan_read', { lines: body.lines.length, seconds });
    } catch (e) {
      // fetch() itself failing means no connection; browsers word it "Failed to fetch" or "Load failed".
      const offline = e instanceof TypeError;
      const message = offline
        ? `No connection, so the ${mode === 'import' ? 'list' : 'invoice'} wasn’t read. Check your internet and try again.`
        : e instanceof Error
          ? e.message
          : copy.failed;
      setStep({ kind: 'pick', error: message });
    }
  }

  /** Opens the built-in sample in the same review screen. No AI call, no account, nothing saved. */
  function trySample() {
    const s = sampleFor(mode);
    setSample(s);
    setLines(s.read.lines);
    setLineErrors({});
    setStep({ kind: 'review', invoice: s.read, label: s.label, extras: {} });
    track('sample_opened', { mode, signed_in: !signedOut });
  }

  function backToPick() {
    if (step.kind === 'review' && !sample) keepReview(mode, venueId, null);
    setSample(null);
    setResumed(false);
    setStep({ kind: 'pick' });
  }

  /** The sample's result: what saving would have done, and the drinks the rises push over target. */
  function finishSample(s: Sample) {
    const errors: Record<string, string> = {};
    const summary: SaveSummary = { added: 0, updated: 0, failed: 0 };
    const updated: PriceItem[] = [];
    for (const line of lines.filter((l) => l.include)) {
      const match = findMatch(line, s.before);
      const input = toPriceItemInput(line, match);
      const problem = lineProblem(line, input);
      if (problem) {
        errors[line.id] = problem;
        summary.failed += 1;
      } else if (match) {
        summary.updated += 1;
        updated.push({ ...input, id: match.id });
      } else summary.added += 1;
    }
    if (summary.failed > 0) {
      setLines((prev) => prev.filter((l) => errors[l.id]));
      setLineErrors(errors);
      return;
    }
    const report = updated.length > 0 ? priceRiseReport(s.before, applyUpdates(s.before, updated), s.cocktails) : null;
    track('sample_finished', { mode, added: summary.added, updated: summary.updated, over_target: report?.overTarget.length ?? 0 });
    setStep({ kind: 'done', summary, report, cocktails: s.cocktails, delivered: 0, deliveryError: null, sample: true });
  }

  async function upgrade() {
    if (!session) return;
    setUpgrading(true);
    try {
      await startCheckout(session.access_token, 'bottle_import');
    } catch (e) {
      setStep({ kind: 'pick', error: e instanceof Error ? e.message : 'Something went wrong. Try again.', needsPro: true });
      setUpgrading(false);
    }
  }

  function update(id: string, patch: Partial<InvoiceLine>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  async function save() {
    if (sample) return finishSample(sample);
    const chosen = lines.filter((l) => l.include);
    const errors: Record<string, string> = {};
    const summary: SaveSummary = { added: 0, updated: 0, failed: 0 };
    // The price list as it was, and each bottle as updated: for the price-rise alerts.
    const before = priceList.items;
    const updated: PriceItem[] = [];
    // What this invoice brought in, for the next inventory count (Pro once billing is on).
    const vendor = step.kind === 'review' ? step.invoice.vendor : '';
    const deliveries: { priceItemId: string; units: number; vendor: string }[] = [];
    setSaving(true);
    for (const line of chosen) {
      const match = findMatch(line, priceList.items);
      const input = toPriceItemInput(line, match);
      const problem = lineProblem(line, input);
      if (problem) {
        errors[line.id] = problem;
        summary.failed += 1;
        continue;
      }
      try {
        const saved = await priceList.save(input);
        savedLines.current.push(line);
        if (mode === 'invoice' && line.quantity !== null && line.quantity > 0) {
          deliveries.push({ priceItemId: saved.id, units: line.quantity, vendor });
        }
        if (match) {
          summary.updated += 1;
          updated.push(saved);
        } else summary.added += 1;
      } catch (e) {
        errors[line.id] = e instanceof Error ? e.message : 'Could not save.';
        summary.failed += 1;
      }
    }
    const { report, cocktails } = await priceAlertsFor(before, updated);
    const { delivered, deliveryError } = await logDeliveries(deliveries, step.kind === 'review' ? invoiceDay(step.invoice.invoiceDate) : '');
    if (summary.failed === 0 && mode === 'invoice' && step.kind === 'review') {
      await logInvoice(step.invoice, step.label);
    }
    if (mode === 'invoice') historyChanged();
    setSaving(false);
    if (mode === 'import') track('bottle_import_saved', { added: summary.added, updated: summary.updated, failed: summary.failed });
    else track('invoice_scan_saved', { added: summary.added, updated: summary.updated, failed: summary.failed });
    if (summary.failed > 0) {
      // Keep the review open with only the lines that still need fixing.
      setLines((prev) => prev.filter((l) => errors[l.id]));
      setLineErrors(errors);
      return;
    }
    setStep({ kind: 'done', summary, report, cocktails, delivered, deliveryError, sample: false });
  }

  /** Logs what arrived, so Received fills in on the next count. A failure never undoes the save. */
  async function logDeliveries(deliveries: { priceItemId: string; units: number; vendor: string }[], invoiceDate: string) {
    const db = getSupabase();
    if (deliveries.length === 0 || !db || !venueId || plan === 'free') return { delivered: 0, deliveryError: null };
    try {
      // Received on the invoice's date, not the day it was scanned, so it lands in the right count.
      await recordDeliveries(db, deliveries, venueId, { receivedAt: receivedAtFor(invoiceDate), uploadId: uploadId.current });
      track('deliveries_logged', { items: deliveries.length });
      return { delivered: deliveries.length, deliveryError: null };
    } catch (e) {
      return {
        delivered: 0,
        deliveryError: `Couldn't log these deliveries for Inventory (${e instanceof Error ? e.message : 'try again'}). Type them in when you count.`,
      };
    }
  }

  /** The date printed on the invoice, as read or as fixed here (yyyy-mm-dd, or '' to clear it). */
  function setInvoiceDate(day: string) {
    setStep((prev) => (prev.kind === 'review' ? { ...prev, invoice: { ...prev.invoice, invoiceDate: day } } : prev));
  }

  /** Files the whole invoice under its date on the Invoices & sales tab. A failure never undoes the save. */
  async function logInvoice(invoice: InvoiceRead, label: string) {
    const db = getSupabase();
    const lines = savedLines.current;
    savedLines.current = [];
    if (lines.length === 0 || !db || !venueId || plan === 'free') return;
    try {
      const record = invoiceUpload(invoice, lines, label);
      await logUpload(db, venueId, record, uploadId.current);
      uploadId.current = newId();
      track('invoice_filed', { lines: record.lines.length });
    } catch {
      // The prices and deliveries are saved; only the tab misses this one.
    }
  }

  /** Which drinks the saved prices pushed over target. Never blocks saving: no alert beats a failed save. */
  async function priceAlertsFor(before: PriceItem[], updated: PriceItem[]): Promise<{ report: PriceAlertReport | null; cocktails: SavedCocktail[] }> {
    if (updated.length === 0) return { report: null, cocktails: [] };
    try {
      const db = getSupabase();
      const cocktails = db && session && venueId ? withoutExample(await listAccountCocktails(db, venueId)) : [];
      return { report: priceRiseReport(before, applyUpdates(before, updated), cocktails), cocktails };
    } catch {
      return { report: priceRiseReport(before, applyUpdates(before, updated), []), cocktails: [] };
    }
  }

  const chosenCount = lines.filter((l) => l.include).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/80 p-2 sm:items-center sm:p-4"
      // A tap outside the box closes it only when there's nothing in it to lose (not while reading or checking lines).
      onClick={() => !saving && (step.kind === 'pick' || step.kind === 'done') && onClose()}
      data-testid={t('backdrop')}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-panel"
        data-testid={t('dialog')}
      >
        <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6 sm:pt-6 [@media(max-height:500px)]:pt-3">
          <div>
            <h2 id="scan-title" className="font-serif text-2xl text-cream">
              {copy.title}
              {mode === 'import' && (
                <span className="ml-2 align-middle text-[10px] uppercase tracking-wider text-brass">Pro</span>
              )}
            </h2>
            {/* On a phone held sideways, room goes to the invoice lines, not the description. */}
            <p className={'mt-1 text-sm text-muted ' + (step.kind === 'pick' ? '' : '[@media(max-height:500px)]:hidden')}>
              {copy.intro}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="-m-2 p-2 text-2xl leading-none text-muted hover:text-cream" aria-label="Close">
            ×
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5 sm:px-6">
          {step.kind === 'pick' && signedOut && (
            <div className="flex flex-col gap-3" data-testid={t('signed-out')}>
              <SampleOffer mode={mode} onTry={trySample} testId={t('sample-offer')} buttonTestId={t('sample')} />
              <p className="mt-2 text-cream [@media(max-height:500px)]:mt-0">
                {mode === 'import' ? 'Sign in to import your bottle list.' : 'Sign in to scan invoices.'}
              </p>
              {enabled ? (
                <SignInForm
                  from={mode === 'import' ? 'bottle_import' : 'invoice_scan'}
                  testIdPrefix={t('sign-in')}
                  autoFocus
                  intro={<>No password: we email you a link and a 6-digit code. Enter the code here and you can upload right away.</>}
                  sentNote="Enter the code from the email below to carry on here."
                />
              ) : (
                <p className="text-sm text-muted">Accounts aren&apos;t set up on this site yet.</p>
              )}
            </div>
          )}

          {step.kind === 'pick' && !signedOut && (locked || step.needsPro) && (
            <div className="flex flex-col items-start gap-3 rounded-xl border border-brass/40 p-4" data-testid={t('locked')}>
              <p className="text-cream">
                {mode === 'import' ? 'Importing a bottle list' : 'This'} is part of Shakewise Pro.
              </p>
              <p className="text-sm text-muted">
                Upload the sheet you already keep and your whole price list is built in a couple of minutes, instead of adding bottles one at a time.
              </p>
              <button
                type="button"
                onClick={() => void upgrade()}
                disabled={upgrading}
                className="rounded-md bg-brass px-4 py-2 font-medium text-ink disabled:opacity-60"
                data-testid={t('upgrade')}
              >
                {upgrading ? 'Opening checkout…' : upgradeLabel(trial)}
              </button>
              <button type="button" onClick={trySample} className="py-1 text-sm text-brass underline-offset-2 hover:underline" data-testid={t('sample')}>
                {SAMPLE_COPY[mode].button} first
              </button>
              {step.error && step.error !== NEEDS_PRO_IMPORT_MESSAGE && (
                <p className="text-sm text-bad" data-testid={t('error')}>
                  {step.error}
                </p>
              )}
            </div>
          )}

          {step.kind === 'pick' && !signedOut && !(locked || step.needsPro) && (
            <div className="flex flex-col gap-3">
              <input
                ref={fileInput}
                type="file"
                accept={
                  mode === 'import'
                    ? '.xlsx,.csv,.tsv,.xls,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/*'
                    : 'image/*,application/pdf'
                }
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void read({ file: f });
                }}
                data-testid={t('file')}
              />
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="rounded-xl border border-dashed border-brass/60 px-4 py-10 text-center text-brass hover:bg-brass/5"
                data-testid={t('choose')}
              >
                {mode === 'import' ? (
                  <>
                    <span className="block text-lg font-medium">Choose your bottle list</span>
                    <span className="mt-1 block text-sm text-muted">Excel (.xlsx), CSV or PDF. A photo of a printed list works too.</span>
                  </>
                ) : (
                  <>
                    <span className="block text-lg font-medium">Take a photo or choose a file</span>
                    <span className="mt-1 block text-sm text-muted">JPG, PNG or PDF up to 20 MB. Lay the invoice flat, in good light.</span>
                  </>
                )}
              </button>
              {mode === 'import' && (
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (link.trim()) void read({ url: link });
                  }}
                >
                  <label htmlFor="import-link" className="text-sm text-muted">
                    Or paste a Google Sheets or Google Docs link
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="import-link"
                      type="url"
                      inputMode="url"
                      autoComplete="off"
                      className={inputClass + ' min-w-0 flex-1'}
                      placeholder="https://docs.google.com/spreadsheets/d/…"
                      value={link}
                      onChange={(e) => setLink(e.target.value)}
                      data-testid={t('link')}
                    />
                    <button
                      type="submit"
                      disabled={!link.trim()}
                      className="shrink-0 rounded-md border border-brass px-4 py-2 text-brass hover:bg-brass/10 disabled:opacity-50"
                      data-testid={t('link-submit')}
                    >
                      Read link
                    </button>
                  </div>
                  <p className="text-xs text-muted">Share it as “Anyone with the link can view” first. Every tab is read.</p>
                </form>
              )}
              {step.error && (
                <p className="text-sm text-bad" data-testid={t('error')}>
                  {step.error}
                </p>
              )}
            </div>
          )}
          {step.kind === 'reading' && (
            <div className="py-10" data-testid={t('reading')}>
              <PourLoader
                label={step.spreadsheet ? 'Opening your spreadsheet…' : step.uploading ? 'Uploading your file…' : copy.reading}
                hint={step.spreadsheet ? undefined : copy.readingTime}
              />
            </div>
          )}

          {step.kind === 'review' && (
            <div className="flex flex-col gap-4" data-testid={t('review')}>
              {resumed && !sample && (
                <p className="rounded-lg border border-line px-3 py-2 text-sm text-cream" data-testid={t('resumed')}>
                  Picked up where you left off. Nothing goes on your price list until you tap Save.
                </p>
              )}
              {sample && (
                <p className="rounded-lg border border-brass/40 bg-brass/5 px-3 py-2 text-sm text-cream" data-testid={t('sample-banner')}>
                  <span className="mr-2 text-[10px] uppercase tracking-wider text-brass">Sample</span>
                  {SAMPLE_COPY[mode].banner}
                </p>
              )}
              <p className="text-sm text-muted" data-testid={t('review-summary')}>
                {mode === 'import'
                  ? `${step.label} · ${lines.length} bottle${lines.length === 1 ? '' : 's'}. Check each one and fix anything that's wrong. Untick anything you don't want saved.`
                  : `${[step.invoice.vendor, sample ? step.invoice.invoiceDate : ''].filter(Boolean).join(' · ') || 'Invoice'} · ${lines.length} line${lines.length === 1 ? '' : 's'}. Untick anything you don't want saved.`}
              </p>
              {mode === 'invoice' && !sample && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm" data-testid={t('dates')}>
                  <label className="flex items-center gap-2 text-muted">
                    Invoice date
                    <input
                      type="date"
                      value={invoiceDay(step.invoice.invoiceDate)}
                      max={dayOf()}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      className="rounded-md border border-line bg-ink px-2 py-1 text-cream"
                      data-testid={t('invoice-date')}
                    />
                  </label>
                  <span className="text-muted">
                    Uploaded <span className="text-cream" data-testid={t('uploaded-date')}>{dayLabel(dayOf())}</span>
                  </span>
                  {!invoiceDay(step.invoice.invoiceDate) && (
                    <span className="w-full text-xs text-warn" data-testid={t('no-date')}>
                      No date was read on this invoice. Add it, or it&apos;s filed under today on Invoices &amp; sales.
                    </span>
                  )}
                </div>
              )}
              {(step.extras.skippedRows ?? 0) > 0 && (
                <p className="text-sm text-warn" data-testid={t('skipped')}>
                  Only the first {MAX_IMPORT_ROWS.toLocaleString()} rows were read ({step.extras.skippedRows} more not read). Save these, then import the rest as a second file.
                </p>
              )}
              {(step.extras.unreadParts ?? 0) > 0 && (
                <p className="text-sm text-warn" data-testid={t('unread')}>
                  About {(step.extras.unreadParts ?? 0) * ROWS_PER_PART} rows couldn&apos;t be read this time. Save these, then import the file again to pick up the rest: bottles you already saved are matched, not doubled.
                </p>
              )}
              <ul className="flex flex-col gap-3">
                {lines.map((line, i) => {
                  const match = findMatch(line, matchList);
                  const candidate = matchCandidate(line, matchList);
                  const priceChanged = match && line.cost !== null && Math.abs(match.cost - line.cost) >= 0.005;
                  return (
                    <li
                      key={line.id}
                      className={'rounded-xl border p-3 ' + (line.include ? 'border-line bg-ink' : 'border-line/50 bg-ink/40 opacity-70')}
                      data-testid={t('line')}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={line.include}
                          onChange={(e) => update(line.id, { include: e.target.checked })}
                          className="mt-2.5 h-4 w-4 accent-[#c2a061]"
                          aria-label={`Save ${line.name}`}
                          data-testid={t('line-include')}
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <input
                            className={field}
                            value={line.name}
                            maxLength={120}
                            onChange={(e) => update(line.id, { name: e.target.value })}
                            aria-label={`Line ${i + 1} name`}
                          />
                          {(line as SampleLine).source && (
                            <p className="-mt-1 text-xs text-muted" data-testid={t('line-source')}>
                              The sheet said: <span className="font-mono">{(line as SampleLine).source}</span>
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-x-2 text-xs">
                            <p data-testid={t('line-match')}>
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
                                data-testid={t('line-not-match')}
                              >
                                Different bottle? Save as new
                              </button>
                            )}
                            {line.category !== 'other' && !match && candidate && (
                              <button
                                type="button"
                                onClick={() => update(line.id, { matchId: candidate.item.id })}
                                className="py-1 text-brass underline-offset-2 hover:underline"
                                data-testid={t('line-use-match')}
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
                                problemTestId={t('line-size-problem')}
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted">
                              {COST_LABEL[line.format]}
                              <AmountInput
                                className={field}
                                value={line.cost}
                                onValue={(n) => update(line.id, { cost: n })}
                                aria-label={`Line ${i + 1} price`}
                                data-testid={t('line-price')}
                                problemTestId={t('line-price-problem')}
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
                                    update(line.id, {
                                      format,
                                      units_per_case: format === 'case' ? (line.units_per_case ?? 24) : null,
                                      // A can size isn't a keg size: clear it so the keg buttons below are used.
                                      ...(format === 'keg' && (line.size_ml ?? 0) < 5000 ? { size_ml: null } : {}),
                                    });
                                  }}
                                  aria-label={`Line ${i + 1} bought as`}
                                >
                                  <option value="case">Case</option>
                                  <option value="keg">Keg</option>
                                  <option value="bottle">Single bottle</option>
                                </select>
                              </label>
                            )}
                            {mode === 'invoice' && plan !== 'free' && (
                              <label className="flex flex-col gap-1 text-xs text-muted">
                                Received ({RECEIVED_UNIT[line.format]})
                                <AmountInput
                                  className={field}
                                  value={line.quantity}
                                  onValue={(n) => update(line.id, { quantity: n })}
                                  aria-label={`Line ${i + 1} received`}
                                  data-testid={t('line-received')}
                                />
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
                          {line.format === 'keg' && (
                            <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label={`Line ${i + 1} keg size`}>
                              <span className="text-muted">Keg size:</span>
                              {KEG_OPTIONS.map((k) => (
                                <button
                                  key={k.key}
                                  type="button"
                                  aria-pressed={line.size_ml === k.ml}
                                  onClick={() => update(line.id, { size_ml: k.ml })}
                                  className={
                                    'rounded-full border px-3 py-1.5 ' +
                                    (line.size_ml === k.ml ? 'border-brass bg-brass text-ink' : 'border-line text-cream hover:border-brass')
                                  }
                                  data-testid={t('line-keg')}
                                >
                                  {k.label.split(' (')[0]}
                                </button>
                              ))}
                            </div>
                          )}
                          {line.note && (
                            <p className="text-xs text-warn" data-testid={t('line-note')}>
                              Check: {line.note}
                            </p>
                          )}
                          {lineErrors[line.id] && (
                            <p className="text-xs text-bad" data-testid={t('line-error')}>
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
            <div className="flex flex-col items-start gap-4 py-4" data-testid={t('done')}>
              <p className="text-lg text-good" data-testid={t('summary')}>
                {step.sample ? sampleSummaryText(step.summary) : summaryText(step.summary)}
              </p>
              <p className="text-sm text-muted">
                {step.sample
                  ? `With your own ${mode === 'import' ? 'list' : 'invoice'}, these save to your price list and every cocktail using them is repriced.`
                  : 'Cocktails using these bottles are repriced already. Add menu prices on the Menu check-up tab.'}
              </p>
              {step.delivered > 0 && (
                <p className="text-sm text-cream" data-testid={t('delivered')}>
                  What arrived is logged: Received fills in for {step.delivered} item{step.delivered === 1 ? '' : 's'} on your next
                  inventory count.
                </p>
              )}
              {step.deliveryError && (
                <p className="text-sm text-warn" data-testid={t('delivery-error')}>
                  {step.deliveryError}
                </p>
              )}
              {step.report && <PriceAlerts report={step.report} cocktails={step.cocktails} testId={t('alerts')} sample={step.sample} />}
              {step.sample ? (
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      track('sample_own_tapped', { mode, signed_in: !signedOut });
                      backToPick();
                    }}
                    className="rounded-md bg-brass px-4 py-2 font-medium text-ink"
                    data-testid={t('sample-own')}
                  >
                    {SAMPLE_COPY[mode].own}
                  </button>
                  <button type="button" onClick={onClose} className="rounded-md border border-brass px-4 py-2 text-brass" data-testid={t('close')}>
                    Done
                  </button>
                </div>
              ) : (
                <div className="flex gap-3">
                  <button type="button" onClick={backToPick} className="rounded-md border border-brass px-4 py-2 text-brass">
                    {copy.again}
                  </button>
                  <button type="button" onClick={onClose} className="rounded-md bg-brass px-4 py-2 font-medium text-ink" data-testid={t('close')}>
                    Done
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {step.kind === 'review' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-6 [@media(max-height:500px)]:py-2">
            <button type="button" onClick={backToPick} disabled={saving} className="-my-1 py-1 text-sm text-muted hover:text-cream" data-testid={t('back')}>
              {sample ? 'Back' : copy.different}
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving || chosenCount === 0}
              className="rounded-md bg-brass px-4 py-2 font-medium text-ink disabled:opacity-50"
              data-testid={t('save')}
            >
              {saving ? 'Saving…' : sample ? `Save ${chosenCount} (sample)` : `Save ${chosenCount} to my price list`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The offer shown before signing in: see the result on a built-in sample first. */
function SampleOffer({ mode, onTry, testId, buttonTestId }: { mode: Mode; onTry: () => void; testId: string; buttonTestId: string }) {
  const c = SAMPLE_COPY[mode];
  return (
    // On a phone held sideways it's one short row, so the sign-in below still fits on screen.
    <div
      className="flex flex-col items-start gap-2 rounded-xl border border-brass/40 p-4 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:items-center [@media(max-height:500px)]:justify-between [@media(max-height:500px)]:py-2"
      data-testid={testId}
    >
      <p className="text-cream">{c.offer}</p>
      <p className="text-sm text-muted [@media(max-height:500px)]:hidden">{c.detail}</p>
      <button
        type="button"
        onClick={onTry}
        className="mt-1 shrink-0 rounded-md bg-brass px-4 py-2 font-medium text-ink [@media(max-height:500px)]:mt-0"
        data-testid={buttonTestId}
      >
        {c.button}
      </button>
    </div>
  );
}

/** A fresh id for an invoice on Invoices & sales. */
function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}
