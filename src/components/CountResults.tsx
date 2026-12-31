'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SavedCocktail } from '@/lib/cocktails';
import SalesUpload from './SalesUpload';
import { businessDaysBetween, periodForReport, periodLabel, reportLabel, salesFromSold, type SalesPeriod } from '@/lib/sales-periods';
import { formatMoney, formatPct } from '@/lib/costing';
import {
  batchOnHand,
  batchValue,
  countValue,
  expectedUsage,
  formatUnits,
  INVENTORY_CATEGORY_LABEL,
  orderList,
  summarizeVariance,
  usageBetween,
  variance,
  type InventoryCount,
  type SaleLine,
} from '@/lib/inventory';
import { parseAmount } from '@/lib/parse';
import { formatBatches } from '@/lib/batch-count';
import { inventoryReport, inventoryTotals, type Report } from '@/lib/export-report';
import { SISTER } from '@/lib/app-switch';
import { combineReports, type ReportPart } from '@/lib/combined-report';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from './AuthProvider';
import { useVenue } from './VenueProvider';
import ExportButtons from './ExportButtons';
import OrderSend from './OrderSend';
import { orderMessage } from '@/lib/order-message';
import { listWaste, wasteBetween, type WasteEntry } from '@/lib/waste';
import { listDeliveriesBetween, receivedByItem } from '@/lib/deliveries';
import { lastVendors, ordersByVendor } from '@/lib/order-vendors';
import { useHistoryVersion } from '@/lib/history-events';
import type { PriceItem } from '@/lib/price-list';

export function countDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function Stat({ label, value, hint, tone, testId }: { label: string; value: string; hint?: string; tone?: string; testId: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
      <p className={'mt-1 text-2xl font-semibold tabular-nums ' + (tone ?? 'text-cream')} data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** A drink that can be sold: a cocktail with linked bottles, or a bottle poured on its own. */
export interface Sellable {
  key: string;
  name: string;
  detail: string;
  /** Its sell price (a cocktail's) or menu price (a bottle's), for what a sales report brought in. */
  price: number | null;
}

/** What can be sold, for the sales report: cocktails with linked bottles, and each bottle on its own. */
export function sellables(cocktails: SavedCocktail[], items: PriceItem[]): Sellable[] {
  return [
    ...cocktails
      .filter((c) => !c.batch && c.rows.some((r) => r.priceItemId || r.batchId))
      .map((c) => ({ key: `cocktail:${c.id}`, name: c.name.trim() || 'Untitled cocktail', detail: 'Cocktail', price: parseAmount(c.sellPrice ?? '') })),
    ...items.map((i) => ({ key: `item:${i.id}`, name: i.name, detail: `${INVENTORY_CATEGORY_LABEL[i.category]} on its own`, price: i.menu_price ?? null })),
  ];
}

/**
 * One saved count: what the shelf is worth, what to order, and (against the count before it)
 * what was used and how much of that the drinks sold explain.
 */
export default function CountResults({
  count,
  previous,
  items,
  cocktails,
  onSaveSales,
  onEdit,
  onDelete,
  focusSales = false,
  canChange = true,
  periods,
  onMoveSales,
  wasteVersion = 0,
  onSaveLines,
}: {
  count: InventoryCount;
  previous: InventoryCount | null;
  items: PriceItem[];
  cocktails: SavedCocktail[];
  onSaveSales: (sales: SaleLine[]) => Promise<void>;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  /** Opened from an "Upload sales report" button: bring the sales card into view. */
  focusSales?: boolean;
  /** False for Staff looking at someone else's count: they can read it, not change it. */
  canChange?: boolean;
  /** Every period, to spot a report that belongs on a different count. */
  periods?: SalesPeriod[];
  /** Puts a report's sales on the count that closes its dates instead. */
  onMoveSales?: (countId: string, sales: SaleLine[]) => Promise<void>;
  /** Goes up when the Waste log changes, to load it again. */
  wasteVersion?: number;
  /** Saves new lines on this count (Received updated from invoices dated in its period). */
  onSaveLines?: (lines: InventoryCount['lines']) => Promise<void>;
}) {
  const value = countValue(count.lines, count.batches);
  const batchesOnHand = (count.batches ?? []).filter((b) => batchOnHand(b) > 0);
  const parById = useMemo(() => new Map(items.map((i) => [i.id, i.par ?? null])), [items]);
  const orders = orderList(count.lines, parById);
  const orderTotal = orders.reduce((s, o) => s + o.order * o.cost, 0);

  const drinks = useMemo(() => sellables(cocktails, items), [cocktails, items]);
  const [sold, setSold] = useState<Record<string, string>>(() =>
    Object.fromEntries(count.sales.map((s) => [s.key, String(s.sold)])),
  );
  const [salesState, setSalesState] = useState<{ kind: 'idle' | 'saving' | 'saved' | 'error'; text?: string }>({ kind: 'idle' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  // A report whose dates belong to another period: offered there instead.
  const [misplaced, setMisplaced] = useState<{ period: SalesPeriod; sales: SaleLine[]; from: string; to: string } | null>(null);
  const [moving, setMoving] = useState(false);
  const typedAny = Object.values(sold).some((v) => v && v !== '0');
  const [showManual, setShowManual] = useState(typedAny);
  const salesCard = useRef<HTMLDivElement>(null);
  const kitchen = useKitchenCounts();
  const { session } = useAuth();
  const venue = useVenue().venue;
  const filed = useHistoryVersion();
  // The Waste log: what was logged in this count's period comes out of the gap.
  const [waste, setWaste] = useState<WasteEntry[]>([]);
  const venueId = venue?.id;
  const hasPrevious = previous !== null;
  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !hasPrevious) return;
    let cancelled = false;
    listWaste(db, venueId, items)
      .then((list) => !cancelled && setWaste(list))
      .catch(() => {
        // Without it the gap just includes the waste, as before.
      });
    return () => {
      cancelled = true;
    };
  }, [venueId, hasPrevious, items, wasteVersion, filed]);

  // Invoices dated in this count's period, which may have been scanned after it was saved:
  // what they brought in that Received doesn't show yet.
  const filedForInvoices = filed;
  const [invoiced, setInvoiced] = useState<Record<string, number> | null>(null);
  const [updating, setUpdating] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');
  const previousAt = previous?.countedAt ?? null;
  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !previousAt) return;
    let cancelled = false;
    listDeliveriesBetween(db, venueId, previousAt, count.countedAt)
      .then((list) => !cancelled && setInvoiced(receivedByItem(list)))
      .catch(() => {
        // Without it there's just no suggestion.
      });
    return () => {
      cancelled = true;
    };
  }, [venueId, previousAt, count.countedAt, filedForInvoices]);
  // Who last delivered each bottle (the past 400 days of scanned invoices), so the order splits by rep.
  const [vendors, setVendors] = useState<Map<string, string>>(new Map());
  const anyOrder = orders.length > 0;
  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !anyOrder) return;
    let cancelled = false;
    const from = new Date(new Date(count.countedAt).getTime() - 400 * 24 * 60 * 60 * 1000).toISOString();
    listDeliveriesBetween(db, venueId, from, count.countedAt)
      .then((list) => !cancelled && setVendors(lastVendors(list)))
      .catch(() => {
        // Without it the order is one list.
      });
    return () => {
      cancelled = true;
    };
  }, [venueId, anyOrder, count.countedAt, filedForInvoices]);
  const byVendor = ordersByVendor(orders, vendors);
  const notReceived = invoiced
    ? count.lines
        .map((l) => ({ line: l, invoiced: invoiced[l.itemId] ?? 0 }))
        .filter(({ line, invoiced: units }) => units - (line.received ?? 0) > 0.0001)
    : [];

  async function updateReceived() {
    if (!onSaveLines || !invoiced) return;
    setUpdating('saving');
    try {
      await onSaveLines(count.lines.map((l) => ((invoiced[l.itemId] ?? 0) > (l.received ?? 0) ? { ...l, received: invoiced[l.itemId] } : l)));
      setUpdating('done');
    } catch {
      setUpdating('error');
    }
  }

  /** The kitchen's count closest to this one, from Searwise, with this bar count: one file. */
  async function barAndKitchen(): Promise<Report> {
    if (!SISTER) throw new Error('Searwise isn’t connected here.');
    let res: Response;
    try {
      res = await fetch(`${SISTER.url}/api/report/inventory?near=${encodeURIComponent(count.countedAt)}`, {
        headers: { Authorization: `Bearer ${session?.access_token ?? ''}`, ...(venue ? { 'x-shakewise-venue': venue.id } : {}) },
      });
    } catch {
      throw new Error("Couldn't reach Searwise for the kitchen count. Check your connection and try again.");
    }
    const body = (await res.json().catch(() => ({}))) as Partial<ReportPart> & { error?: string };
    if (!res.ok || !body.report || !body.totals) throw new Error(body.error ?? "Couldn't load the kitchen count from Searwise. Try again in a minute.");
    return combineReports(
      { report: inventoryReport(count, previous, items, cocktails, venue?.name ?? '', waste), totals: inventoryTotals(count, previous, items, cocktails, waste) },
      { report: body.report, totals: body.totals },
      venue?.name ?? '',
    );
  }
  useEffect(() => {
    if (focusSales) salesCard.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focusSales]);

  const usage = previous ? usageBetween(previous, count) : [];
  const expected = expectedUsage(count.sales, cocktails, items);
  const wasted = previous ? wasteBetween(waste, previous.countedAt, count.countedAt) : new Map<string, number>();
  const rows = variance(usage, expected, wasted).filter((r) => r.used !== 0 || r.expected !== 0 || r.wasted !== 0);
  const anyWaste = rows.some((r) => r.wasted !== 0);
  const costById = new Map(count.lines.map((l) => [l.itemId, l.cost]));
  const totals = summarizeVariance(rows, costById);
  const formatById = new Map(count.lines.map((l) => [l.itemId, l.format]));
  const usageById = new Map(usage.map((u) => [u.itemId, u]));
  const anyBatched = usage.some((u) => u.startInBatches > 0 || u.endInBatches > 0);

  /** `auto`: a sales box was just left. Saves only when something changed, and says so quietly. */
  async function saveSales(auto = false) {
    const sales: SaleLine[] = drinks
      .map((d) => ({ key: d.key, name: d.name, sold: Math.max(0, Math.floor(parseAmount(sold[d.key] ?? '') ?? 0)) }))
      .filter((s) => s.sold > 0);
    const asSaved = (list: SaleLine[]) => JSON.stringify(list.map((l) => [l.key, l.sold]).sort());
    if (auto && (salesState.kind === 'saving' || asSaved(sales) === asSaved(count.sales))) return;
    setSalesState({ kind: 'saving' });
    try {
      await onSaveSales(sales);
      setSalesState({ kind: 'saved', text: auto ? 'Saved automatically. Variance below is updated.' : 'Saved. Variance below is updated.' });
    } catch (e) {
      setSalesState({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save. Try again.' });
    }
  }

  return (
    <section className="flex flex-col gap-8" data-testid="count-results">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h3 className="font-serif text-2xl text-cream" data-testid="count-results-date">
            {countDate(count.countedAt)}
          </h3>
          {count.note && <p className="text-sm text-muted">{count.note}</p>}
        </div>
        {canChange && (
        <div className="flex gap-3 text-sm">
          <button type="button" onClick={onEdit} className="-my-1 py-1 text-brass hover:underline" data-testid="count-edit">
            Edit count
          </button>
          {confirmDelete ? (
            <span className="flex gap-2">
              <span className="text-muted">Delete this count?</span>
              <button type="button" onClick={() => void onDelete()} className="-my-1 py-1 text-bad hover:underline" data-testid="count-delete-confirm">
                Delete
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="-my-1 py-1 text-muted hover:text-cream">
                Keep
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="-my-1 py-1 text-muted hover:text-bad" data-testid="count-delete">
              Delete
            </button>
          )}
        </div>
        )}
      </div>

      {previous ? (
        <div
          ref={salesCard}
          className="flex scroll-mt-4 flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-4"
          data-testid="sales-card"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="font-serif text-2xl text-cream">Sales from your POS</h4>
            <span className={'text-sm ' + (count.sales.length > 0 ? 'text-good' : 'text-muted')} data-testid="sales-card-status">
              {count.sales.length > 0 ? `${count.sales.length} ${count.sales.length === 1 ? 'drink' : 'drinks'} entered` : 'Not added yet'}
            </span>
          </div>
          <p className="text-sm text-muted">
            Upload the product mix or item sales report for {countDate(previous.countedAt)} to {countDate(count.countedAt)}.
            Shakewise matches each line to your drinks, and the variance below shows what your sales don&apos;t explain.
          </p>
          {canChange ? (
          <>
          <SalesUpload
            drinks={drinks}
            defaultDates={businessDaysBetween(previous.countedAt, count.countedAt)}
            onApply={(fromReport, dates) => {
              setSold(Object.fromEntries(Object.entries(fromReport).map(([key, n]) => [key, String(n)])));
              setSalesState({ kind: 'idle', text: undefined });
              setShowManual(true);
              const match = periods ? periodForReport(periods, dates.from, dates.to) : null;
              setMisplaced(match && match.countId !== count.id ? { period: match, sales: salesFromSold(fromReport, drinks), ...dates } : null);
            }}
          />
          {misplaced && onMoveSales && (
            <div className="flex flex-col gap-2 rounded-lg border border-warn/50 p-3 text-sm" data-testid="sales-misplaced">
              <p className="text-cream">
                This report covers {reportLabel(misplaced.from, misplaced.to)}. That&apos;s your {periodLabel(misplaced.period)} period, not this
                one ({previous ? periodLabel({ from: previous.countedAt, to: count.countedAt }) : countDate(count.countedAt)}).
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={moving}
                  onClick={async () => {
                    setMoving(true);
                    try {
                      await onMoveSales(misplaced.period.countId, misplaced.sales);
                    } catch (e) {
                      setSalesState({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save. Try again.' });
                      setMoving(false);
                    }
                  }}
                  className="rounded-md bg-brass px-3 py-1.5 text-sm font-medium text-ink disabled:opacity-60"
                  data-testid="sales-misplaced-move"
                >
                  {moving ? 'Saving…' : `Put it on ${periodLabel(misplaced.period)}`}
                </button>
                <button type="button" onClick={() => setMisplaced(null)} className="text-sm text-muted hover:text-cream" data-testid="sales-misplaced-keep">
                  Keep it here
                </button>
              </div>
            </div>
          )}
          <details
            className="rounded-lg border border-line p-3"
            open={showManual}
            onToggle={(e) => setShowManual((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary className="cursor-pointer text-sm text-cream" data-testid="sales-manual-toggle">
              {typedAny ? 'Drinks sold (check them, then save)' : 'Or type drinks sold by hand'}
            </summary>
            <p className="mt-2 text-xs text-muted">Cocktails count the bottles linked in their spec.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {drinks.map((d) => (
                <label key={d.key} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 text-cream">
                    {d.name} <span className="text-xs text-muted">{d.detail}</span>
                  </span>
                  <input
                    className="w-20 shrink-0 rounded-md border border-line bg-raised px-2 py-1 text-right tabular-nums text-cream focus:border-brass focus:outline-none"
                    inputMode="numeric"
                    placeholder="0"
                    value={sold[d.key] ?? ''}
                    onChange={(e) => setSold((s) => ({ ...s, [d.key]: e.target.value.replace(/[^\d]/g, '') }))}
                    onBlur={() => void saveSales(true)}
                    aria-label={`${d.name} sold`}
                    data-testid="sales-input"
                  />
                </label>
              ))}
            </div>
          </details>
          </>
          ) : (
            <p className="text-xs text-muted" data-testid="sales-staff-note">
              Sales go on the count by whoever saved it, or a manager.
            </p>
          )}
          {(typedAny || count.sales.length > 0) && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void saveSales()}
                disabled={salesState.kind === 'saving'}
                className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
                data-testid="sales-save"
              >
                {salesState.kind === 'saving' ? 'Saving…' : 'Save drinks sold'}
              </button>
              {salesState.text && (
                <p className={'text-sm ' + (salesState.kind === 'error' ? 'text-bad' : 'text-good')} data-testid="sales-status">
                  {salesState.text}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="rounded-xl border border-line bg-panel p-4 text-sm text-muted" data-testid="sales-card-first-count">
          Your first count. Add your POS sales on the Inventory page any time: they&apos;re kept for your next count, and when you
          save it, variance shows here what your sales explain and what went missing.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <ExportButtons what="inventory" build={() => inventoryReport(count, previous, items, cocktails, '', waste)} />
        {kitchen && <ExportButtons what="bar-kitchen" label="Bar + kitchen" hint="With your Searwise kitchen count, in one file." build={barAndKitchen} />}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="On hand"
          value={formatMoney(value.total)}
          hint={`${count.lines.length} ${count.lines.length === 1 ? 'item' : 'items'} counted${batchesOnHand.length ? `, ${batchesOnHand.length} ${batchesOnHand.length === 1 ? 'batch' : 'batches'}` : ''}`}
          testId="count-value-total"
        />
        {value.byCategory.map((c) => (
          <Stat
            key={c.category}
            label={INVENTORY_CATEGORY_LABEL[c.category]}
            value={formatMoney(c.value)}
            testId={`count-value-${c.category}`}
          />
        ))}
        {batchesOnHand.length > 0 && <Stat label="Batches" value={formatMoney(value.batches)} testId="count-value-batches" />}
      </div>

      {batchesOnHand.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="count-batches-list">
          <h4 className="text-lg text-cream">Batches on hand</h4>
          <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
            {batchesOnHand.map((b) => (
              <li key={b.key} className="flex items-baseline justify-between gap-3 px-4 py-2" data-testid="count-batch-line">
                <span className="text-cream">
                  {b.name} <span className="text-xs text-muted">{formatBatches(batchOnHand(b))} · {b.detail}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted">{b.cost > 0 ? formatMoney(batchValue(b)) : 'no cost yet'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-3" data-testid="order-list">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-lg text-cream">Order list</h4>
          {orders.length > 0 && <p className="text-sm text-muted">About {formatMoney(orderTotal)} at your current prices</p>}
        </div>
        {orders.length === 0 ? (
          <p className="text-sm text-muted" data-testid="order-empty">
            {[...parById.values()].some((p) => p) ? 'Everything is at or above par.' : 'Set a par on the count sheet to get an order list.'}
          </p>
        ) : (
          byVendor.map((g) => (
            <div key={g.vendor ?? ''} className="flex flex-col gap-2" data-testid="order-vendor" data-vendor={g.vendor ?? ''}>
              {(byVendor.length > 1 || g.vendor) && (
                <h5 className="text-sm font-medium text-cream">
                  {g.vendor ?? 'No vendor yet'}{' '}
                  <span className="font-normal text-muted">
                    · {g.orders.length} item{g.orders.length === 1 ? '' : 's'}
                    {g.vendor ? '' : ' · scan their invoices to sort these by vendor'}
                  </span>
                </h5>
              )}
              <OrderSend message={orderMessage(g.orders, { venue: venue?.name, date: new Date(count.countedAt) })} venue={venue?.name} items={g.orders.length} />
              <ul className="divide-y divide-line rounded-xl border border-line bg-panel">
                {g.orders.map((o) => (
                  <li key={o.itemId} className="flex items-baseline justify-between gap-3 px-4 py-2" data-testid="order-row">
                    <span className="text-cream">
                      {o.name}{' '}
                      <span className="text-xs text-muted">
                        {formatUnits(o.onHand, o.format)} on hand · par {o.par}
                      </span>
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-brass" data-testid="order-qty">
                      Order {formatUnits(o.order, o.format)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>

      <div className="flex flex-col gap-3" data-testid="variance">
        <h4 className="text-lg text-cream">Usage and variance</h4>
        {!previous ? (
          <p className="text-sm text-muted" data-testid="variance-needs-two">
            This is your first count. Count again (say, in a week) to see what was used in between, and how much of it your
            sales explain.
          </p>
        ) : (
          <>
            {canChange && onSaveLines && notReceived.length > 0 && (
              <div className="flex flex-col gap-2 rounded-xl border border-brass/60 bg-panel p-4" data-testid="count-invoices-missing">
                <p className="text-sm text-cream">
                  Invoices dated between {countDate(previous.countedAt)} and this count brought in more than its Received shows
                  {notReceived.length === 1 ? '' : ` for ${notReceived.length} bottles`}:
                </p>
                <ul className="text-sm text-muted">
                  {notReceived.slice(0, 8).map(({ line, invoiced: units }) => (
                    <li key={line.itemId} data-testid="count-invoices-missing-line">
                      {line.name}: {formatUnits(Math.round(units * 100) / 100, line.format)} on invoices, Received{' '}
                      {formatUnits(Math.round((line.received ?? 0) * 100) / 100, line.format)}
                    </li>
                  ))}
                  {notReceived.length > 8 && <li>and {notReceived.length - 8} more</li>}
                </ul>
                <p className="text-xs text-muted">
                  Usually an invoice scanned after this count was saved, or one whose date was fixed later. Updating Received changes
                  what this period used; the bottles counted stay as they are.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={updating === 'saving'}
                    onClick={() => void updateReceived()}
                    className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
                    data-testid="count-invoices-apply"
                  >
                    {updating === 'saving' ? 'Updating…' : 'Update Received from invoices'}
                  </button>
                  {updating === 'error' && (
                    <p className="text-sm text-warn" role="alert">
                      Couldn&apos;t update it. Try again.
                    </p>
                  )}
                </div>
              </div>
            )}
            {updating === 'done' && notReceived.length === 0 && (
              <p className="text-sm text-good" role="status" data-testid="count-invoices-updated">
                Received updated from the invoices dated in this period. Usage below is updated.
              </p>
            )}
            <p className="text-sm text-muted">
              Since {countDate(previous.countedAt)}: what went out (last count + received − this count), next to what the
              drinks you sold should have used and what was logged as waste. A gap is pour heavy, unlogged comps or spills,
              breakage or theft.{anyBatched ? ' Liquor in your counted batches counts as still on hand.' : ''}
            </p>
            {count.sales.length === 0 && (
              <p className="text-sm text-brass" data-testid="variance-needs-sales">
                Upload your POS sales report above to see how much of this your sales explain.
              </p>
            )}


            <div className={'grid grid-cols-1 gap-3 ' + (anyWaste ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3')}>
              <Stat label="Used" value={formatMoney(totals.usedValue)} hint="at cost" testId="variance-used" />
              <Stat label="Sales explain" value={formatMoney(totals.expectedValue)} hint="from drinks sold" testId="variance-expected" />
              {anyWaste && <Stat label="Waste logged" value={formatMoney(totals.wastedValue)} hint="kitchen, spills, breakage…" testId="variance-waste" />}
              <Stat
                label="Unaccounted"
                value={formatMoney(totals.gapValue)}
                tone={totals.gapValue > 0.005 ? 'text-bad' : 'text-good'}
                hint={totals.usedValue > 0 ? `${formatPct(Math.max(0, totals.gapValue) / totals.usedValue)} of what was used` : undefined}
                testId="variance-gap"
              />
            </div>

            {rows.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="bg-panel text-left text-xs uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-3 py-2">Bottle</th>
                      <th className="px-3 py-2 text-right">Used</th>
                      <th className="px-3 py-2 text-right">Sales explain</th>
                      {anyWaste && <th className="px-3 py-2 text-right">Waste</th>}
                      <th className="px-3 py-2 text-right">Gap</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.map((r) => {
                      const fmt = formatById.get(r.itemId) ?? 'bottle';
                      return (
                        <tr key={r.itemId} data-testid="variance-row">
                          <td className="px-3 py-2 text-cream">
                            {r.name}
                            {(() => {
                              const u = usageById.get(r.itemId);
                              if (!u || (u.startInBatches === 0 && u.endInBatches === 0)) return null;
                              const show = (n: number) => formatUnits(Math.round(n * 100) / 100, fmt);
                              return (
                                <span className="block text-xs text-muted" data-testid="variance-in-batches">
                                  In batches: {show(u.startInBatches)} then, {show(u.endInBatches)} now
                                </span>
                              );
                            })()}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatUnits(Math.round(r.used * 100) / 100, fmt)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatUnits(Math.round(r.expected * 100) / 100, fmt)}</td>
                          {anyWaste && (
                            <td className="px-3 py-2 text-right tabular-nums" data-testid="variance-waste-units">
                              {r.wasted ? formatUnits(Math.round(r.wasted * 100) / 100, fmt) : '—'}
                            </td>
                          )}
                          <td className={'px-3 py-2 text-right tabular-nums ' + (r.gapValue > 0.005 ? 'text-bad' : 'text-muted')} data-testid="variance-gap-value">
                            {formatMoney(r.gapValue)}
                            {r.gapPct !== null && <span className="text-xs"> ({formatPct(r.gapPct)})</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** Whether this venue counts its kitchen in Searwise too (the bar + kitchen download shows only then). */
function useKitchenCounts(): boolean {
  const { session } = useAuth();
  const venueId = useVenue().venue?.id ?? null;
  const [found, setFound] = useState<{ venueId: string; yes: boolean } | null>(null);
  useEffect(() => {
    const db = getSupabase();
    if (!SISTER || !db || !session || !venueId) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await db.from('food_counts').select('counted_at').eq('venue_id', venueId).limit(1);
      if (!cancelled) setFound({ venueId, yes: !error && (data ?? []).length > 0 });
    })();
    return () => {
      cancelled = true;
    };
  }, [session, venueId]);
  return Boolean(found && found.venueId === venueId && found.yes);
}
