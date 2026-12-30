'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import { startCheckout } from '@/lib/checkout';
import { BETA_ENDS_SHORT, billingTurnedOn, PRO_PRICE_LABEL, proFreeText, TRIAL_NOTE, upgradeLabel } from '@/lib/billing';
import { formatMoney, formatPct } from '@/lib/costing';
import { activeMonths, dayOfIso, inRange, monthLabel, monthRange, periodSummary, purchasesIn, rangeLabel, wasteIn, type DayRange, type PeriodSummary } from '@/lib/monthly';
import { listUploads, type UploadRecord } from '@/lib/upload-history';
import { useHistoryVersion } from '@/lib/history-events';
import { listWaste, type WasteEntry } from '@/lib/waste';
import { deleteMonthTotals, listMonthTotals, monthCost, monthPct, monthSalesTotal, saveMonthTotals, type MonthTotals } from '@/lib/month-totals';
import TermsNote from './TermsNote';
import { countValue, onHand, type InventoryCount, type SaleLine } from '@/lib/inventory';
import { DEMO_ITEMS, demoCounted, forgetDemoCount, moveDemoEntries, readDemoCount, recallDemoCount, rememberDemoCount, type DemoCount } from '@/lib/inventory-demo';
import { openTool, type Tool } from '@/lib/tool-events';
import { deleteCount, listCounts, saveCount } from '@/lib/inventory-db';
import { listDeliveriesBetween, receivedByItem, withInvoiced } from '@/lib/deliveries';
import type { PriceItem } from '@/lib/price-list';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';
import CountResults, { countDate, sellables } from './CountResults';
import PendingSales from './PendingSales';
import SalesByPeriod from './SalesByPeriod';
import CompareCost from './CompareCost';
import { salesPeriods } from '@/lib/sales-periods';
import CountImport from './CountImport';
import MonthTotalsForm from './MonthTotalsForm';
import type { VoiceItem, VoiceTotal } from '@/lib/voice-count';
import CountSheet, { draftLines, emptyEntry, type AutosaveState, type CountDraft } from './CountSheet';
import { deleteAccountDraft, loadAccountDraft, newerDraft, saveAccountDraft } from '@/lib/count-drafts';
import SignInForm from './SignInForm';
import { useCocktailStore } from './useCocktailStore';
import { batchEntries, batchesForEdit, batchVoiceItem, countableBatches, draftBatchLines } from '@/lib/batch-count';
import { usePlanInfo } from './usePlan';
import { usePriceList } from './usePriceList';
import { useCanEdit, useVenue } from './VenueProvider';
import UploadsHistory from './UploadsHistory';
import WasteLog from './WasteLog';
import { firstOwnedVenueId } from '@/lib/venues';

const WHAT_IT_DOES = [
  'Count the bar in tenths, bottle by bottle, on your phone',
  'See what your stock is worth, by category',
  'Set pars and get an order list after every count',
  'Variance: what went out vs what your sales explain',
];

/** Inventory: a Pro feature. Free for every signed-in account while billing is off. */
/** `openSales` goes up by one each time an "Upload sales report" button elsewhere is pressed. */
export default function InventoryView({ openSales = 0 }: { openSales?: number }) {
  const { enabled, session } = useAuth();
  const { plan, trial } = usePlanInfo();

  return (
    <section className="flex flex-col gap-6" data-testid="inventory-view">
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-serif text-3xl text-cream">Inventory</h2>
          <span className="rounded-full border border-brass/50 px-3 py-0.5 text-xs text-brass" data-testid="inventory-plan">
            {plan === 'beta' ? `Pro · free during the beta, until ${BETA_ENDS_SHORT}` : 'Pro'}
          </span>
        </div>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Count what&apos;s on the shelf, see what it&apos;s worth, know what to order, and find where pours go missing.
        </p>
      </div>

      {!enabled ? (
        <p className="text-sm text-muted">Inventory needs accounts, which aren&apos;t set up on this copy of Shakewise.</p>
      ) : !session ? (
        <InventoryDemo openSales={openSales} />
      ) : plan === 'loading' || plan === null ? (
        <p className="text-sm text-muted">Checking your plan…</p>
      ) : plan === 'free' ? (
        <Locked reason="upgrade" trial={trial} />
      ) : (
        <VenueWorkspace userId={session.user.id} openSales={openSales} />
      )}
    </section>
  );
}

const noSubscription = () => () => {};

/** Signed out, or signed in without Pro once billing is on: what inventory does, and the way in. */
function Locked({ reason, trial = false }: { reason: 'signin' | 'upgrade'; trial?: boolean }) {
  const { session } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Known only in the browser (build setting or this browser's preview switch).
  const billingOn = useSyncExternalStore(noSubscription, billingTurnedOn, () => false);

  async function upgrade() {
    if (!session) return;
    setBusy(true);
    setError('');
    try {
      await startCheckout(session.access_token, 'inventory');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5" data-testid="inventory-locked">
      <ul className="flex flex-col gap-1.5 text-sm text-cream">
        {WHAT_IT_DOES.map((t) => (
          <li key={t}>· {t}</li>
        ))}
      </ul>
      {reason === 'signin' ? (
        <SignInForm
          from="inventory"
          testIdPrefix="inventory"
          intro={<>Sign in to count inventory. It&apos;s part of Shakewise Pro, {proFreeText(billingOn)}.</>}
          sentNote="Your bottles are ready to count as soon as you sign in."
        />
      ) : (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            onClick={() => void upgrade()}
            disabled={busy}
            className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
            data-testid="inventory-upgrade"
          >
            {busy ? 'Opening checkout…' : `${upgradeLabel(trial)} · ${trial ? `then ${PRO_PRICE_LABEL}` : PRO_PRICE_LABEL}`}
          </button>
          {trial && <p className="text-xs text-muted">{TRIAL_NOTE}</p>}
          <TermsNote className="text-xs text-muted" />
          {error && <p className="text-sm text-bad">{error}</p>}
        </div>
      )}
    </div>
  );
}

const DRAFT_KEY = (userId: string) => `shakewise.inventoryDraft.v1:${userId}`;

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Noon local time, so a date never shifts a day when shown in another time zone. */
const dateToIso = (date: string) => new Date(`${date}T12:00:00`).toISOString();
const isoToDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function loadDraft(userId: string): CountDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY(userId));
    const parsed = raw ? (JSON.parse(raw) as CountDraft) : null;
    return parsed && typeof parsed.date === 'string' && parsed.entries ? parsed : null;
  } catch {
    return null;
  }
}

function storeDraft(userId: string, draft: CountDraft | null) {
  try {
    if (draft) window.localStorage.setItem(DRAFT_KEY(userId), JSON.stringify(draft));
    else window.localStorage.removeItem(DRAFT_KEY(userId));
  } catch {
    // Storage blocked: the count still works until the page closes.
  }
}

type Mode = { kind: 'home' } | { kind: 'counting' } | { kind: 'view'; id: string; focusSales?: boolean };

/** The open venue's counts. A count in progress is kept per venue. */
function VenueWorkspace({ userId, openSales }: { userId: string; openSales: number }) {
  const venueId = useVenue().venue?.id;
  const [tab, setTab] = useState<'counts' | 'uploads' | 'waste'>('counts');
  // Goes up when the Waste log changes, so the counts' variance loads it again.
  const [wasteVersion, setWasteVersion] = useState(0);
  // "Upload sales report" from elsewhere opens the counts, where the report goes.
  const [seenSales, setSeenSales] = useState(openSales);
  if (openSales !== seenSales) {
    setSeenSales(openSales);
    setTab('counts');
  }
  if (!venueId) return <p className="text-sm text-muted">Loading your venue…</p>;
  const tabs = [
    ['counts', 'Counts'],
    ['uploads', 'Invoices & sales'],
    ['waste', 'Waste log'],
  ] as const;
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex gap-5 overflow-x-auto border-b border-line sm:gap-6" role="tablist" aria-label="Inventory">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={'-mb-px shrink-0 border-b-2 pb-2 text-sm ' + (tab === key ? 'border-brass text-cream' : 'border-transparent text-muted hover:text-cream')}
            onClick={() => setTab(key)}
            data-testid={`inventory-tab-${key}`}
          >
            {label}
          </button>
        ))}
      </nav>
      {/* The counts stay mounted, so a count in progress is just as it was when you come back. */}
      <div hidden={tab !== 'counts'}>
        <Workspace key={venueId} userId={userId} venueId={venueId} openSales={openSales} wasteVersion={wasteVersion} />
      </div>
      {tab === 'uploads' && <UploadsHistory key={venueId} userId={userId} venueId={venueId} />}
      {tab === 'waste' && <WasteLog key={venueId} userId={userId} venueId={venueId} onChanged={() => setWasteVersion((n) => n + 1)} />}
    </div>
  );
}

function Workspace({ userId, venueId, openSales, wasteVersion = 0 }: { userId: string; venueId: string; openSales: number; wasteVersion?: number }) {
  // The count in progress is saved per person and venue (the first venue keeps the old key).
  const draftKey = firstOwnedVenueId(useVenue().venues) === venueId ? userId : `${userId}:${venueId}`;
  const venueName = useVenue().venue?.name ?? '';
  const [printing, setPrinting] = useState<'idle' | 'busy' | 'failed'>('idle');
  // Staff count and fix their own counts; a teammate's count is theirs to read.
  const canEdit = useCanEdit();
  const priceList = usePriceList();
  const store = useCocktailStore();
  const [counts, setCounts] = useState<InventoryCount[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraftState] = useState<CountDraft | null>(() => loadDraft(draftKey));
  const [mode, setMode] = useState<Mode>({ kind: 'home' });
  // The month shown on the counts list and its beverage cost (the newest month with counts until picked).
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  // Or any dates: the summary and the counts follow them.
  const [customRange, setCustomRange] = useState<DayRange | null>(null);
  // Invoices (by the date on them) and waste (by the day it happened), for the summary.
  const [history, setHistory] = useState<{ uploads: UploadRecord[]; waste: WasteEntry[] }>({ uploads: [], waste: [] });
  const filed = useHistoryVersion();
  // Past months entered from the bar's own sheet (Add a past month).
  const [sheets, setSheets] = useState<MonthTotals[]>([]);
  // The Add a past month form: closed, open for a new month, or open on a saved one.
  const [addingMonth, setAddingMonth] = useState<false | 'new' | MonthTotals>(false);
  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    let cancelled = false;
    listMonthTotals(db, venueId)
      .then((rows) => !cancelled && setSheets(rows))
      .catch(() => !cancelled && setSheets([]));
    return () => {
      cancelled = true;
    };
  }, [venueId]);
  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    let cancelled = false;
    void Promise.allSettled([listUploads(db, venueId), listWaste(db, venueId, priceList.items)]).then(([u, w]) => {
      if (cancelled) return;
      setHistory({ uploads: u.status === 'fulfilled' ? u.value : [], waste: w.status === 'fulfilled' ? w.value : [] });
    });
    return () => {
      cancelled = true;
    };
  }, [venueId, priceList.items, wasteVersion, filed]);
  // "Upload an existing count" open on the page.
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // A count from the signed-out demo, if this browser just did one (offered while the bar is empty).
  const [demoCount] = useState<DemoCount | null>(() => recallDemoCount());
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  // Autosave: the count in progress also goes to the account (count_drafts), a moment after each
  // change and as soon as a box is left, so it survives a closed tab or a switch to another phone.
  const [autosave, setAutosave] = useState<AutosaveState>({ kind: 'idle' });
  // Goes up when the account's copy replaces this phone's, so boxes showing it start over from it.
  const [draftLoads, setDraftLoads] = useState(0);
  const toSync = useRef<CountDraft | null | undefined>(undefined); // undefined: nothing waiting
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncing = useRef(false);

  const retry = useRef<() => void>(() => {});

  const sync = useCallback(async () => {
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = null;
    const db = getSupabase();
    if (!db || syncing.current) return;
    syncing.current = true;
    let failed = false;
    try {
      // Changes made while one save is on its way go up right after it, newest last.
      while (toSync.current !== undefined) {
        const next = toSync.current;
        toSync.current = undefined;
        if (next) setAutosave({ kind: 'saving' });
        try {
          if (next) await saveAccountDraft(db, userId, venueId, next);
          else await deleteAccountDraft(db, userId, venueId);
          if (next) setAutosave({ kind: 'saved', at: Date.now() });
        } catch {
          // Kept on this phone meanwhile; the newest change is tried again shortly.
          if (toSync.current === undefined) toSync.current = next;
          if (next) setAutosave({ kind: 'offline' });
          failed = true;
          break;
        }
      }
    } finally {
      syncing.current = false;
    }
    if (failed) syncTimer.current = setTimeout(() => retry.current(), 10000);
  }, [userId, venueId]);
  useEffect(() => {
    retry.current = () => void sync();
  }, [sync]);

  const latestDraft = useRef(draft);
  useEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  const setDraft = useCallback(
    (next: CountDraft | null) => {
      const stamped = next ? { ...next, changedAt: Date.now() } : null;
      setDraftState(stamped);
      storeDraft(draftKey, stamped);
      toSync.current = stamped;
      if (syncTimer.current) clearTimeout(syncTimer.current);
      // Finished or thrown away: clear it from the account straight away. Otherwise wait for a pause.
      syncTimer.current = setTimeout(() => void sync(), stamped ? 1500 : 0);
    },
    [draftKey, sync],
  );

  // A count started on another phone (or before this tab was closed) carries on here; one typed
  // here while offline goes up to the account.
  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    let cancelled = false;
    loadAccountDraft(db, userId, venueId)
      .then((saved) => {
        if (cancelled) return;
        // This phone's copy as it is now (typing may have carried on while the account answered).
        const local = loadDraft(draftKey);
        const best = newerDraft(local, saved);
        if (best && best === saved && best !== local) {
          setDraftState(saved);
          storeDraft(draftKey, saved);
          setDraftLoads((n) => n + 1);
          setAutosave({ kind: 'saved', at: saved.changedAt ?? Date.now() });
        } else if (local && best === local && local !== saved) {
          toSync.current = local;
          void sync();
        }
      })
      .catch(() => {
        // No account copy reachable: this phone's copy carries on, and saves once it's back.
      });
    return () => {
      cancelled = true;
    };
  }, [userId, venueId, draftKey, sync]);

  // Leaving the page or switching apps saves what's waiting.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void sync();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      void sync();
    };
  }, [sync]);

  useEffect(() => {
    const db = getSupabase();
    if (!db) return;
    let cancelled = false;
    listCounts(db, venueId)
      .then((rows) => !cancelled && setCounts(rows))
      .catch((e: Error) => !cancelled && setLoadError(e.message));
    return () => {
      cancelled = true;
    };
  }, [venueId]);

  // Oldest first is easier to reason about for "the count before this one".
  const byDate = useMemo(
    () => [...(counts ?? [])].sort((a, b) => a.countedAt.localeCompare(b.countedAt)),
    [counts],
  );
  const items = priceList.items;
  // Batches that can be counted: house-made recipes with a yield, and batches from the Batches tab.
  const countBatches = useMemo(() => countableBatches(store.cocktails, items), [store.cocktails, items]);

  /** A blank sheet to count on paper: every bottle and batch, no costs. Photograph it later to upload the count. */
  async function printSheet() {
    setPrinting('busy');
    try {
      const { printableCount, printableCountPdfBytes, printableFileName } = await import('@/lib/printable-count');
      const { download } = await import('@/lib/export-files');
      const sheet = printableCount(items, countBatches, venueName);
      download(new Blob([printableCountPdfBytes(sheet)], { type: 'application/pdf' }), `${printableFileName(sheet)}.pdf`);
      track('count_sheet_printed', { items: sheet.rows });
      setPrinting('idle');
    } catch (e) {
      console.error('Count sheet failed', e);
      setPrinting('failed');
    }
  }
  // Correcting a saved count keeps what was in its batches that day.
  const editing = draft?.editingId ? (counts ?? []).find((c) => c.id === draft.editingId) : undefined;
  const sheetBatches = useMemo(() => (editing ? batchesForEdit(editing.batches, countBatches) : countBatches), [editing, countBatches]);

  // "Upload sales report" from the toolbar: open the latest count at its sales card, once the counts are in.
  const [handledSales, setHandledSales] = useState(0);
  // With fewer than two counts it opens the sales card on this page, brought into view.
  const [focusSales, setFocusSales] = useState(0);
  if (openSales > handledSales && counts !== null && mode.kind !== 'counting') {
    setHandledSales(openSales);
    setFocusSales((n) => n + 1);
    const latestCount = byDate[byDate.length - 1];
    setMode(byDate.length >= 2 && latestCount ? { kind: 'view', id: latestCount.id, focusSales: true } : { kind: 'home' });
  }

  // A count started (bottles entered, or a saved count being corrected), as opposed to POS sales
  // waiting for the next count with nothing counted yet.
  const counting = Boolean(draft && (draft.editingId || Object.keys(draft.entries).length > 0));

  /** POS sales added before the count that closes the period: kept in the count in progress (autosaved). */
  function setPendingSales(sales: SaleLine[]) {
    if (draft) setDraft({ ...draft, sales });
    else setDraft({ date: today(), note: '', entries: {}, sales });
    track('inventory_sales_pending', { drinks: sales.length });
  }

  /** An uploaded count, checked: it opens on the count sheet under its date, to review and save. */
  async function applyImported(totals: VoiceTotal[], date: string) {
    const batchKeys = new Set(countBatches.map((b) => b.key));
    const counted: CountDraft['entries'] = Object.fromEntries(
      totals.filter((t) => !batchKeys.has(t.itemId)).map((t) => [t.itemId, { ...emptyEntry(), full: String(t.full), partial: t.partial }]),
    );
    const batches: NonNullable<CountDraft['batches']> = Object.fromEntries(
      totals.filter((t) => batchKeys.has(t.itemId)).map((t) => [t.itemId, { full: String(t.full), partial: t.partial }]),
    );
    // Received fills in from the invoices dated in its period, as for a count typed here.
    const { received, from } = await invoicedFor(date);
    const entries = withInvoiced(counted, received);
    const any = Object.values(entries).some((e) => e.invoiced !== undefined);
    setDraft({
      date,
      note: 'Uploaded count',
      entries,
      ...(Object.keys(batches).length ? { batches } : {}),
      ...(any && from ? { invoicedSince: from } : {}),
      ...(draft?.sales?.length ? { sales: draft.sales } : {}),
    });
    setImporting(false);
    setMode({ kind: 'counting' });
  }

  async function startCount() {
    setSaveError(null);
    if (draft && counting) {
      setMode({ kind: 'counting' });
      track('inventory_count_started', { items: items.length, resumed: true });
      return;
    }
    // Received starts with what scanned invoices brought in, by the invoices' dates, since the count before.
    const date = today();
    const { received, from } = await invoicedFor(date);
    const entries = withInvoiced({}, received);
    const invoiced = Object.keys(entries).length;
    const waitingSales = draft?.sales?.length ? { sales: draft.sales } : {};
    setDraft({ date, note: draft?.note ?? '', entries, ...(invoiced && from ? { invoicedSince: from } : {}), ...waitingSales });
    setMode({ kind: 'counting' });
    track('inventory_count_started', { items: items.length, resumed: false, invoiced });
  }

  /**
   * What invoices brought in for a count on `date`: deliveries dated after the count before it, up
   * to that date. Nothing when there's no count before (the first count is where stock starts).
   */
  async function invoicedFor(date: string, editingId?: string): Promise<{ received: Record<string, number>; from: string | null }> {
    const at = dateToIso(date);
    const before = byDate.filter((c) => c.id !== editingId && c.countedAt < at);
    const prev = before[before.length - 1];
    const db = getSupabase();
    if (!prev || !db) return { received: {}, from: null };
    try {
      return { received: receivedByItem(await listDeliveriesBetween(db, venueId, prev.countedAt, at)), from: prev.countedAt };
    } catch {
      // No deliveries is better than no count: Received can still be typed in.
      return { received: {}, from: null };
    }
  }

  /** A new count's date changed: Received follows the invoices for the new dates; anything typed by hand stays. */
  async function refillReceived(date: string) {
    const { received, from } = await invoicedFor(date);
    // The draft as it is now: typing may have carried on while the deliveries were fetched.
    const prev = latestDraft.current;
    if (!prev || prev.editingId || prev.date !== date) return;
    const entries = withInvoiced(prev.entries, received);
    const { invoicedSince: _old, ...rest } = prev;
    void _old;
    const any = Object.values(entries).some((e) => e.invoiced !== undefined);
    setDraft({ ...rest, entries, ...(any && from ? { invoicedSince: from } : {}) });
  }

  function changeDraft(next: CountDraft) {
    const dateChanged = draft !== null && next.date !== draft.date && Boolean(next.date) && !next.editingId;
    setDraft(next);
    if (dateChanged) void refillReceived(next.date);
  }

  function editCount(count: InventoryCount) {
    setDraft({
      date: isoToDate(count.countedAt),
      note: count.note,
      editingId: count.id,
      entries: Object.fromEntries(
        count.lines.map((l) => [l.itemId, { ...emptyEntry(), full: l.full ? String(l.full) : '', partial: l.partial, received: l.received ? String(l.received) : '' }]),
      ),
      batches: batchEntries(count.batches),
    });
    setSaveError(null);
    setMode({ kind: 'counting' });
  }

  async function save() {
    const db = getSupabase();
    if (!db || !draft) return;
    setSaving(true);
    setSaveError(null);
    try {
      const existing = draft.editingId ? (counts ?? []).find((c) => c.id === draft.editingId) : undefined;
      const saved = await saveCount(db, {
        id: draft.editingId,
        countedAt: dateToIso(draft.date),
        note: draft.note.trim(),
        lines: draftLines(items, draft),
        batches: draftBatchLines(sheetBatches, draft.batches),
        // A correction keeps the count's sales; a new count takes any POS sales added before it.
        sales: existing ? existing.sales : (draft.sales ?? []),
      }, venueId);
      setCounts((prev) => [saved, ...(prev ?? []).filter((c) => c.id !== saved.id)]);
      setDraft(null);
      setMode({ kind: 'view', id: saved.id });
      track('inventory_count_saved', { items: saved.lines.length, edited: Boolean(draft.editingId) });
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save the count. Try again.');
    } finally {
      setSaving(false);
    }
  }

  /** A saved count's lines changed (Received updated from invoices dated in its period). */
  async function saveLines(count: InventoryCount, lines: InventoryCount['lines']) {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    const saved = await saveCount(db, { ...count, lines }, venueId);
    setCounts((prev) => (prev ?? []).map((c) => (c.id === saved.id ? saved : c)));
    track('inventory_received_updated', { items: lines.length });
  }

  async function saveSales(count: InventoryCount, sales: SaleLine[]) {
    const db = getSupabase();
    if (!db) throw new Error('Accounts are not available right now.');
    const saved = await saveCount(db, { ...count, sales }, venueId);
    setCounts((prev) => (prev ?? []).map((c) => (c.id === saved.id ? saved : c)));
    track('inventory_sales_saved', { drinks: sales.length });
  }

  async function remove(count: InventoryCount) {
    const db = getSupabase();
    if (!db) return;
    await deleteCount(db, count.id);
    setCounts((prev) => (prev ?? []).filter((c) => c.id !== count.id));
    setMode({ kind: 'home' });
  }

  /** "Keep the demo bar": the example bottles go on the list, and the demo count (if any) carries on. */
  async function keepDemo() {
    setSeeding(true);
    setSeedError(null);
    track('inventory_empty_action', { action: 'keep_demo', demo_counted: demoCounted(demoCount) });
    try {
      const newIds: Record<string, string> = {};
      for (const { id, ...bottle } of DEMO_ITEMS) newIds[id] = (await priceList.save(bottle)).id;
      if (demoCount && demoCounted(demoCount) > 0) {
        setDraft({ date: today(), note: demoCount.note, entries: moveDemoEntries(demoCount, newIds) });
        setMode({ kind: 'counting' });
      }
      forgetDemoCount();
    } catch (e) {
      setSeedError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setSeeding(false);
    }
  }

  async function savePar(item: PriceItem, par: number | null) {
    await priceList.save({ ...item, par });
  }

  if (loadError) return <p className="text-sm text-bad">{loadError}</p>;
  if (counts === null || priceList.loading) return <p className="text-sm text-muted">Loading your counts…</p>;

  if (items.length === 0 || seeding) {
    return <EmptyBar demoCounted={demoCounted(demoCount)} seeding={seeding} error={seedError} onKeepDemo={() => void keepDemo()} />;
  }

  if (mode.kind === 'counting' && draft) {
    return (
      <CountSheet
        items={items}
        draft={draft}
        onChange={changeDraft}
        onSavePar={savePar}
        onSave={() => void save()}
        onCancel={() => {
          // Discarding the bottles keeps any POS sales waiting for the next count.
          setDraft(!draft.editingId && draft.sales?.length ? { date: today(), note: '', entries: {}, sales: draft.sales } : null);
          setMode(draft.editingId ? { kind: 'view', id: draft.editingId } : { kind: 'home' });
        }}
        saving={saving}
        error={saveError}
        autosave={autosave}
        onLeaveField={() => void sync()}
        batches={sheetBatches}
      />
    );
  }

  if (mode.kind === 'view') {
    const index = byDate.findIndex((c) => c.id === mode.id);
    const count = byDate[index];
    if (count) {
      return (
        <div className="flex flex-col gap-4">
          <button type="button" onClick={() => setMode({ kind: 'home' })} className="-my-1 w-fit py-1 text-sm text-brass hover:underline" data-testid="inventory-back">
            ← All counts
          </button>
          <CountResults
            key={count.id}
            count={count}
            previous={index > 0 ? byDate[index - 1] : null}
            items={items}
            cocktails={store.cocktails}
            onSaveSales={(sales) => saveSales(count, sales)}
            onSaveLines={(lines) => saveLines(count, lines)}
            onEdit={() => editCount(count)}
            onDelete={() => remove(count)}
            focusSales={mode.focusSales}
            canChange={canEdit || !count.userId || count.userId === userId}
            periods={salesPeriods(byDate)}
            wasteVersion={wasteVersion}
            onMoveSales={async (id, sales) => {
              const target = byDate.find((c) => c.id === id);
              if (!target) return;
              await saveSales(target, sales);
              track('sales_report_moved', { drinks: sales.length });
              setMode({ kind: 'view', id, focusSales: true });
            }}
          />
        </div>
      );
    }
  }

  const latest = byDate[byDate.length - 1];
  const months = [...new Set([...activeMonths(byDate, history.uploads, history.waste), ...sheets.map((t) => t.month)])].sort().reverse();
  async function saveSheet(t: MonthTotals) {
    const db = getSupabase();
    if (!db) throw new Error('offline');
    await saveMonthTotals(db, venueId, t);
    setSheets((prev) => [t, ...prev.filter((p) => p.month !== t.month)].sort((a, b) => b.month.localeCompare(a.month)));
    setAddingMonth(false);
    setCustomRange(null);
    setPickedMonth(t.month);
  }
  async function removeSheet(month: string) {
    const db = getSupabase();
    if (!db) return;
    await deleteMonthTotals(db, venueId, month);
    setSheets((prev) => prev.filter((p) => p.month !== month));
    track('month_totals_removed', {});
  }
  const shownMonth = pickedMonth && months.includes(pickedMonth) ? pickedMonth : (months[0] ?? null);
  const range: DayRange | null = customRange ?? (shownMonth ? monthRange(shownMonth) : null);
  const rangeName = customRange ? rangeLabel(customRange) : shownMonth ? monthLabel(shownMonth) : '';
  const sheetShown = !customRange && shownMonth ? (sheets.find((t) => t.month === shownMonth) ?? null) : null;
  const countsShown = range ? [...byDate].reverse().filter((c) => inRange(dayOfIso(c.countedAt), range)) : [];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void startCount()} className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink" data-testid="inventory-start">
          {draft && counting ? (draft.editingId ? 'Continue editing a count' : 'Continue your count') : 'Start a count'}
        </button>
        {!counting && (
          <button
            type="button"
            onClick={() => setImporting(true)}
            className="rounded-md border border-brass px-4 py-2 text-sm text-brass hover:bg-brass/10"
            data-testid="inventory-import-count"
          >
            Upload an existing count
          </button>
        )}
        {!counting && canEdit && (
          <button
            type="button"
            onClick={() => setAddingMonth('new')}
            className="rounded-md border border-line px-4 py-2 text-sm text-cream hover:border-brass"
            data-testid="inventory-add-month"
          >
            Add a past month
          </button>
        )}
        <button
          type="button"
          onClick={() => void printSheet()}
          disabled={printing === 'busy'}
          className="rounded-md border border-line px-4 py-2 text-sm text-cream hover:border-brass disabled:opacity-50"
          data-testid="inventory-print-sheet"
        >
          {printing === 'busy' ? 'Making the sheet…' : 'Print a count sheet'}
        </button>
        {printing === 'failed' && (
          <span className="text-sm text-bad" role="alert" data-testid="inventory-print-error">
            The count sheet couldn&apos;t be made. Try again.
          </span>
        )}
        {draft && counting && (
          <span className="text-sm text-muted" data-testid="inventory-draft-note">
            {Object.keys(draft.entries).length} bottles entered so far, {autosave.kind === 'saved' ? 'saved to your account' : 'kept on this device'}.
          </span>
        )}
      </div>

      {addingMonth && !counting && (
        <MonthTotalsForm
          key={addingMonth === 'new' ? 'new' : addingMonth.month}
          today={today()}
          existing={sheets}
          start={addingMonth === 'new' ? undefined : addingMonth}
          onSave={saveSheet}
          onClose={() => setAddingMonth(false)}
        />
      )}

      {importing && !counting && (
        <CountImport items={[...voiceItemsFor(items), ...countBatches.map(batchVoiceItem)]} today={today()} onApply={applyImported} onClose={() => setImporting(false)} />
      )}

      {byDate.length >= 2 ? (
        <SalesByPeriod
          counts={byDate}
          drinks={sellables(store.cocktails, items)}
          onSave={async (id, sales) => {
            const target = byDate.find((c) => c.id === id);
            if (target) await saveSales(target, sales);
          }}
          onOpen={(id) => setMode({ kind: 'view', id, focusSales: true })}
          canUpload={canEdit}
        />
      ) : (
        <PendingSales
          key={draftLoads}
          drinks={sellables(store.cocktails, items)}
          sales={draft?.sales ?? []}
          onChange={setPendingSales}
          lastCountDate={latest ? countDate(latest.countedAt) : null}
          focusKey={focusSales}
          canChange={canEdit || !latest || !latest.userId || latest.userId === userId}
        />
      )}

      {counts.length === 0 && (
        <p className="text-sm text-muted" data-testid="inventory-no-counts">
          No counts yet. {items.length} bottles are on your list, ready to count.
        </p>
      )}
      {(counts.length > 0 || sheets.length > 0) && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h3 className="text-lg text-cream">Counts</h3>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-xs text-muted">
                Dates
                <select
                  className="rounded-md border border-line bg-raised px-3 py-1.5 text-sm text-cream focus:border-brass focus:outline-none"
                  value={customRange ? CUSTOM : (shownMonth ?? '')}
                  onChange={(e) => {
                    if (e.target.value === CUSTOM) {
                      const start = shownMonth ? monthRange(shownMonth).from : today();
                      setCustomRange({ from: start, to: today() < start ? start : today() });
                      track('inventory_dates_picked', { custom: true });
                      return;
                    }
                    setCustomRange(null);
                    setPickedMonth(e.target.value);
                    track('inventory_month_picked', { months: months.length });
                  }}
                  data-testid="inventory-month"
                >
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                  <option value={CUSTOM}>Pick dates…</option>
                </select>
              </label>
              {customRange && (
                <>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    From
                    <input
                      type="date"
                      value={customRange.from}
                      max={customRange.to}
                      onChange={(e) => e.target.value && setCustomRange({ from: e.target.value, to: customRange.to < e.target.value ? e.target.value : customRange.to })}
                      className="rounded-md border border-line bg-raised px-3 py-1 text-sm text-cream"
                      data-testid="inventory-from"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    To
                    <input
                      type="date"
                      value={customRange.to}
                      min={customRange.from}
                      onChange={(e) => e.target.value && setCustomRange({ from: customRange.from > e.target.value ? e.target.value : customRange.from, to: e.target.value })}
                      className="rounded-md border border-line bg-raised px-3 py-1 text-sm text-cream"
                      data-testid="inventory-to"
                    />
                  </label>
                </>
              )}
            </div>
          </div>
          {sheetShown ? (
            <SheetMonthCard
              name={rangeName}
              totals={sheetShown}
              counts={countsShown.length}
              canChange={canEdit}
              onEdit={() => setAddingMonth(sheetShown)}
              onRemove={() => removeSheet(sheetShown.month)}
            />
          ) : range && (
            <PeriodCard
              name={rangeName}
              summary={periodSummary(byDate, range, store.cocktails, items)}
              purchases={purchasesIn(history.uploads, range)}
              waste={wasteIn(history.waste, range)}
            />
          )}
          {counts.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
            {countsShown.length === 0 && (
              <li className="px-4 py-3 text-sm text-muted" data-testid="inventory-no-counts-in-range">
                No counts in {rangeName}. The stock shown is from your last count before it.
              </li>
            )}
            {countsShown.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setMode({ kind: 'view', id: c.id })}
                    className="flex w-full items-baseline justify-between gap-3 px-4 py-3 text-left hover:bg-raised"
                    data-testid="count-history-row"
                  >
                    <span className="text-cream">
                      {countDate(c.countedAt)}
                      {c === latest && <span className="ml-2 text-xs text-brass">latest</span>}
                      {c.note && <span className="block text-xs text-muted">{c.note}</span>}
                    </span>
                    <span className="shrink-0 tabular-nums text-cream">{formatMoney(countValue(c.lines, c.batches).total)}</span>
                  </button>
                </li>
              ))}
          </ul>
          )}
        </div>
      )}

      {(byDate.length >= 2 || sheets.length > 0) && <CompareCost counts={byDate} cocktails={store.cocktails} items={items} sheets={sheets} />}
    </div>
  );
}

/** The Dates picker's "Pick dates…" choice. */
const CUSTOM = 'custom';

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function voiceItemsFor(items: PriceItem[]): VoiceItem[] {
  return items.map((i) => ({
    id: i.id,
    name: i.name,
    type: i.type,
    format: (i.format ?? 'bottle') as VoiceItem['format'],
    sizeMl: i.size_ml,
    unitsPerCase: i.units_per_case ?? null,
  }));
}

/** A month at a glance: its beverage cost %, what went out, what sold, and stock at either end. */
/** What a month, or any dates picked, cost: by when things happened, not when they were entered. */
function PeriodCard({
  name,
  summary: m,
  purchases,
  waste,
}: {
  name: string;
  summary: PeriodSummary;
  purchases: { total: number; invoices: number };
  waste: { total: number; entries: number };
}) {
  let note: string | null = null;
  if (m.periods === 0) note = 'No count period ends in these dates. The % needs two counts and the sales in between.';
  else if (m.sales === 0) note = 'Add POS sales to the counts in these dates (with sell prices on your drinks) to see the %.';
  else if (m.periodsWithoutSales > 0)
    note = `${m.periodsWithoutSales} of ${m.periods} count periods in these dates have no sales yet, so they're left out of the %.`;
  const stat = (label: string, value: string, testId: string, hint?: string) => (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular-nums text-cream" data-testid={testId}>
        {value}
      </dd>
      {hint && <dd className="text-xs text-muted">{hint}</dd>}
    </div>
  );
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" data-testid="month-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-cream" data-testid="month-name">
          {name} beverage cost
        </p>
        <p className="font-serif text-3xl tabular-nums text-cream" data-testid="month-pct">
          {m.pct === null ? '—' : formatPct(m.pct)}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
        {stat('Used, at cost', formatMoney(m.used), 'month-used')}
        {stat('Sales', formatMoney(m.sales), 'month-sales')}
        {stat(
          'Purchases',
          formatMoney(purchases.total),
          'month-purchases',
          `${purchases.invoices} ${purchases.invoices === 1 ? 'invoice' : 'invoices'} dated in these dates`,
        )}
        {stat(`Opening stock${m.opening ? ` (${shortDate(m.opening.at)})` : ''}`, m.opening ? formatMoney(m.opening.value) : '—', 'month-opening')}
        {stat(`Closing stock${m.closing ? ` (${shortDate(m.closing.at)})` : ''}`, m.closing ? formatMoney(m.closing.value) : '—', 'month-closing')}
        {stat('Waste', formatMoney(waste.total), 'month-waste', `${waste.entries} logged`)}
      </dl>
      <p className="text-xs text-muted" data-testid="month-counts">
        {m.counts.length} {m.counts.length === 1 ? 'count' : 'counts'} in {name}
        {m.periods > 0 ? `, ${m.periods} ${m.periods === 1 ? 'period' : 'periods'} ending in it` : ''}. Everything here goes by the
        date it happened (the count date, the invoice date, the day waste was logged), however late it was entered.
      </p>
      {note && (
        <p className="text-xs text-muted" data-testid="month-note">
          {note}
        </p>
      )}
    </div>
  );
}

/** A month entered from the bar's own sheet: its beverage cost and the numbers behind it. */
function SheetMonthCard({
  name,
  totals: t,
  counts,
  canChange,
  onEdit,
  onRemove,
}: {
  name: string;
  totals: MonthTotals;
  counts: number;
  canChange: boolean;
  onEdit: () => void;
  onRemove: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState<'idle' | 'busy' | 'failed'>('idle');
  const pct = monthPct(t);
  const stat = (label: string, value: string, testId: string, hint?: string) => (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular-nums text-cream" data-testid={testId}>
        {value}
      </dd>
      {hint && <dd className="text-xs text-muted">{hint}</dd>}
    </div>
  );
  const salesParts = [
    ['Liquor', t.sales.spirit],
    ['Wine', t.sales.wine],
    ['Beer', t.sales.beer],
    ['Other', t.sales.other],
  ].filter(([, v]) => (v as number) > 0) as [string, number][];
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" data-testid="month-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-cream" data-testid="month-name">
          {name} beverage cost
          <span className="ml-2 rounded-full border border-brass/60 px-2 py-0.5 text-[11px] text-brass" data-testid="month-from-sheet">
            From your sheet
          </span>
        </p>
        {/* Two decimals, as month-end sheets write it, so it reads the same as theirs. */}
        <p className="font-serif text-3xl tabular-nums text-cream" data-testid="month-pct">
          {pct === null ? '—' : `${(pct * 100).toFixed(2)}%`}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
        {stat('Used, at cost', formatMoney(monthCost(t)), 'month-used')}
        {stat('Sales', formatMoney(monthSalesTotal(t)), 'month-sales', salesParts.map(([k, v]) => `${k} ${formatMoney(v)}`).join(' · '))}
        {stat('Purchases', formatMoney(t.purchases), 'month-purchases')}
        {stat('Opening stock', formatMoney(t.opening), 'month-opening')}
        {stat('Closing stock', formatMoney(t.closing), 'month-closing')}
        {stat('Left without being sold', formatMoney(t.otherOut), 'month-other-out', t.otherNote || undefined)}
      </dl>
      <p className="text-xs text-muted" data-testid="month-counts">
        Entered from {t.source ? `“${t.source}”` : 'your numbers'}: opening stock + purchases − closing stock − what left without being
        sold, over sales.
        {counts > 0 ? ` ${counts} ${counts === 1 ? 'count is' : 'counts are'} in ${name} too; this month's % uses your sheet.` : ''}
      </p>
      {canChange && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button type="button" onClick={onEdit} className="text-brass hover:underline" data-testid="month-sheet-edit">
            Edit numbers
          </button>
          {confirming ? (
            <>
              <span className="text-muted">Remove {name}&apos;s numbers? This can&apos;t be undone.</span>
              <button
                type="button"
                disabled={removing === 'busy'}
                onClick={() => {
                  setRemoving('busy');
                  onRemove().then(
                    () => setRemoving('idle'),
                    () => setRemoving('failed'),
                  );
                }}
                className="text-bad hover:underline disabled:opacity-50"
                data-testid="month-sheet-remove-confirm"
              >
                Remove
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="text-muted hover:text-cream">
                Keep
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="text-muted hover:text-cream" data-testid="month-sheet-remove">
              Remove
            </button>
          )}
          {removing === 'failed' && (
            <span className="text-bad" role="alert">
              It couldn&apos;t be removed. Try again.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Signed out: count an example bar right away (by voice too), and only asked for an email at Save.
 * Visitors were leaving at a sign-in box before seeing anything; this shows the thing first.
 */
function InventoryDemo({ openSales }: { openSales: number }) {
  const [items, setItems] = useState(DEMO_ITEMS);
  // "Upload sales report" from the toolbar: a tap that only switched screens looked like it did nothing.
  // Show what sales do, with the sign-in, and bring it into view each time the button is pressed.
  const [handledSales, setHandledSales] = useState(0);
  const [showSales, setShowSales] = useState(false);
  if (openSales > handledSales) {
    setHandledSales(openSales);
    setShowSales(true);
  }
  const salesCard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showSales) return;
    const frame = requestAnimationFrame(() => salesCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [showSales, handledSales]);
  const [draft, setDraft] = useState<CountDraft>(() => ({ date: today(), note: '', entries: {} }));
  const [asking, setAsking] = useState(false);
  const [startedAt] = useState(() => Date.now());
  const gate = useRef<HTMLDivElement>(null);
  const billingOn = useSyncExternalStore(noSubscription, billingTurnedOn, () => false);
  const counted = Object.values(draft.entries).filter((e) => e.full !== '' || e.partial > 0).length;

  // Kept in this browser, so after signing in an empty account can carry on with it.
  function change(next: CountDraft) {
    setDraft(next);
    rememberDemoCount(next);
  }

  function askToSave() {
    setAsking(true);
    track('inventory_demo_save_clicked', { counted, seconds: Math.round((Date.now() - startedAt) / 1000) });
    requestAnimationFrame(() => gate.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  return (
    <div className="flex flex-col gap-5" data-testid="inventory-demo">
      <div className="flex flex-col gap-2 rounded-xl border border-brass/60 bg-panel p-4">
        <p className="text-[11px] uppercase tracking-[0.2em] text-brass">Try it on a demo bar</p>
        <p className="text-cream">
          Count these example bottles: tap − / +, or hit <span className="text-brass">Start counting</span> and say it out loud
          (“Tito&apos;s, three and a half. Campari two.”).
        </p>
        <p className="text-sm text-muted">
          Sign in (free, no password) to count your own bar and save it. Inventory is part of Shakewise Pro, {proFreeText(billingOn)}.
        </p>
      </div>

      {showSales && (
        <div ref={salesCard} className="flex scroll-mt-4 flex-col gap-3 rounded-xl border border-brass bg-panel p-4" data-testid="inventory-demo-sales">
          <p className="font-serif text-2xl text-cream">Sales from your POS</p>
          <p className="text-sm text-muted">
            Upload the item sales (product mix) report your POS exports: Excel, CSV, PDF or a photo. Shakewise matches each item
            to your drinks and shows the variance: what went out of the bottles against what your sales explain.
          </p>
          <p className="text-sm text-muted">
            It works on your own counts, so it needs an account: count your bar, count it again, then upload the sales from in
            between. Inventory is part of Shakewise Pro, {proFreeText(billingOn)}.
          </p>
          <SignInForm from="sales_report" testIdPrefix="inventory-sales-sign-in" sentNote="Your own inventory opens as soon as you sign in." />
        </div>
      )}

      {asking && (
        <div ref={gate} className="flex flex-col gap-3 rounded-xl border border-brass bg-panel p-4" data-testid="inventory-demo-gate">
          <p className="font-serif text-2xl text-cream">Count your own bar</p>
          <p className="text-sm text-muted">
            That was the demo bar{counted > 0 ? ` (${counted} counted, ${'$'}${demoTotal(items, draft).toFixed(2)} on hand)` : ''}. Sign in to count your own
            bottles, keep every count, and get your order list and variance. You can bring this demo count with you to keep practising.
          </p>
          <SignInForm
            from="inventory"
            testIdPrefix="inventory"
            autoFocus
            sentNote="Your own inventory opens as soon as you sign in."
          />
        </div>
      )}

      <CountSheet
        items={items}
        draft={draft}
        onChange={change}
        onSavePar={async (item, par) => setItems((list) => list.map((i) => (i.id === item.id ? { ...i, par } : i)))}
        onSave={askToSave}
        onCancel={() => change({ date: today(), note: '', entries: {} })}
        saving={false}
        error={null}
        voiceReader={readDemoCount}
        saveLabel="Save count"
      />

      <ul className="flex flex-col gap-1.5 rounded-xl border border-line p-4 text-sm text-muted" data-testid="inventory-locked">
        {WHAT_IT_DOES.map((t) => (
          <li key={t}>· {t}</li>
        ))}
      </ul>
    </div>
  );
}

function demoTotal(items: PriceItem[], draft: CountDraft): number {
  return draftLines(items, draft).reduce((s, l) => s + onHand(l) * l.cost, 0);
}

/**
 * Signed in with nothing on the price list (often straight after the demo): the ways to get bottles
 * on the list, and the option to keep practising on the demo bar, with its count if one was made.
 */
function EmptyBar({
  demoCounted: counted,
  seeding,
  error,
  onKeepDemo,
}: {
  demoCounted: number;
  seeding: boolean;
  error: string | null;
  onKeepDemo: () => void;
}) {
  function open(tool: Tool) {
    track('inventory_empty_action', { action: tool, demo_counted: counted });
    openTool(tool);
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-5" data-testid="inventory-empty">
      <div className="flex flex-col gap-1">
        <p className="font-serif text-2xl text-cream">Add your bottles to start counting</p>
        <p className="text-sm text-muted">
          Inventory counts the bottles on your price list. Add them with + Add a bottle, bring in the list you already have,
          or scan a distributor invoice.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => open('import')}
          className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink"
          data-testid="inventory-empty-import"
        >
          Import your bottle list
        </button>
        <button
          type="button"
          onClick={() => open('scan')}
          className="rounded-md border border-brass px-4 py-2 text-sm text-brass hover:bg-brass/10"
          data-testid="inventory-empty-scan"
        >
          Scan an invoice
        </button>
        <button
          type="button"
          onClick={() => open('add')}
          className="rounded-md border border-brass px-4 py-2 text-sm text-brass hover:bg-brass/10"
          data-testid="inventory-empty-add"
        >
          + Add a bottle
        </button>
      </div>
      <div className="flex flex-col items-start gap-2 border-t border-line pt-4">
        <p className="text-sm text-muted" data-testid="inventory-empty-demo-note">
          {counted > 0
            ? `Or keep practising: put the demo bar on your list and carry on with the ${counted} ${counted === 1 ? 'bottle' : 'bottles'} you counted.`
            : 'Or keep practising: put the demo bar on your list.'}{' '}
          Its {DEMO_ITEMS.length} bottles have example prices; change or delete them any time.
        </p>
        <button
          type="button"
          onClick={onKeepDemo}
          disabled={seeding}
          className="rounded-md border border-line px-4 py-2 text-sm text-cream hover:border-brass disabled:opacity-60"
          data-testid="inventory-empty-demo"
        >
          {seeding ? 'Adding the demo bar…' : counted > 0 ? 'Keep the demo bar and my count' : 'Keep the demo bar'}
        </button>
        {error && <p className="text-sm text-bad">{error}</p>}
      </div>
    </div>
  );
}
