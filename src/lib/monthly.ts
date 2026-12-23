/**
 * The month on Inventory: every count period that ends in a calendar month, added up. A period runs
 * from one count to the next, so a month's beverage cost is what went out of the bottles in its
 * periods (start + received − end, at cost) over what those periods' drinks sold for.
 * Pure functions only; the screen is src/components/InventoryView.tsx.
 */
import type { SavedCocktail } from './cocktails';
import { countValue, usageBetween, type InventoryCount } from './inventory';
import { priceOf } from './pass';
import type { PriceItem } from './price-list';

/** yyyy-mm of a count, in the time zone of whoever is looking (counts are saved at local noon). */
export function monthOf(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** "December 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** Months with at least one count, newest first. */
export function countMonths(counts: InventoryCount[]): string[] {
  return [...new Set(counts.map((c) => monthOf(c.countedAt)))].sort().reverse();
}

/** yyyy-mm-dd of a moment, in the time zone of whoever is looking. */
export function dayOfIso(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Any stretch of days, both ends included (yyyy-mm-dd). */
export interface DayRange {
  from: string;
  to: string;
}

/** A calendar month as days: "2026-11" is Nov 1 – Nov 30. */
export function monthRange(month: string): DayRange {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** "Nov 1 – Dec 15, 2026" */
export function rangeLabel(r: DayRange): string {
  const fmt = (day: string, year: boolean) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
  };
  if (r.from === r.to) return fmt(r.to, true);
  return `${fmt(r.from, r.from.slice(0, 4) !== r.to.slice(0, 4))} – ${fmt(r.to, true)}`;
}

export const inRange = (day: string, r: DayRange) => day >= r.from && day <= r.to;

export interface PeriodSummary {
  range: DayRange;
  /** Counts taken in the range, oldest first. */
  counts: InventoryCount[];
  /** Periods (count to count) ending in the month. */
  periods: number;
  /** What went out of the bottles in those periods, at cost. */
  used: number;
  /** What the drinks sold in those periods brought in (sell and menu prices). */
  sales: number;
  /** What went out in the periods that have sales: the top of the cost %. */
  usedWithSales: number;
  /** Periods with no sales entered yet (left out of the %). */
  periodsWithoutSales: number;
  /** Beverage cost: usedWithSales ÷ sales. Null with no sales, or nothing used. */
  pct: number | null;
  /** Stock value where the month starts (the count before its first, as in opening + purchases − closing) and at its last count. */
  opening: { at: string; value: number } | null;
  closing: { at: string; value: number } | null;
}

export interface MonthSummary extends PeriodSummary {
  month: string;
}

export function monthSummary(counts: InventoryCount[], month: string, cocktails: SavedCocktail[], items: PriceItem[]): MonthSummary {
  return { ...periodSummary(counts, monthRange(month), cocktails, items), month };
}

/**
 * Any stretch of days, by the dates things happened (count dates, the sales on the counts that close
 * each period), however late they were entered: every count period that ends in the range, added up.
 */
export function periodSummary(counts: InventoryCount[], range: DayRange, cocktails: SavedCocktail[], items: PriceItem[]): PeriodSummary {
  const byDate = [...counts].sort((a, b) => a.countedAt.localeCompare(b.countedAt));
  const cocktailById = new Map(cocktails.map((c) => [c.id, c]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const isIn = (c: InventoryCount) => inRange(dayOfIso(c.countedAt), range);
  const inMonth = byDate.filter(isIn);
  let periods = 0;
  let used = 0;
  let sales = 0;
  let usedWithSales = 0;
  let periodsWithoutSales = 0;
  for (let i = 1; i < byDate.length; i++) {
    const current = byDate[i];
    if (!isIn(current)) continue;
    periods += 1;
    const out = Math.max(0, usageBetween(byDate[i - 1], current).reduce((s, u) => s + u.used * u.cost, 0));
    const sold = current.sales.reduce((s, l) => s + Math.max(0, l.sold) * (priceOf(l.key, cocktailById, itemById) ?? 0), 0);
    used += out;
    if (sold > 0) {
      sales += sold;
      usedWithSales += out;
    } else periodsWithoutSales += 1;
  }
  const firstIndex = byDate.findIndex(isIn);
  // The month opens on the count before its first one: that's where its first period starts.
  // No count in the range: stock as it stood at the last count before it (the shelf as last known).
  const before = byDate.filter((c) => dayOfIso(c.countedAt) < range.from);
  const first = firstIndex > 0 ? byDate[firstIndex - 1] : firstIndex === 0 ? inMonth[0] : before[before.length - 1];
  const last = inMonth[inMonth.length - 1] ?? before[before.length - 1];
  return {
    range,
    counts: inMonth,
    periods,
    used,
    sales,
    usedWithSales,
    periodsWithoutSales,
    pct: sales > 0 && usedWithSales > 0.005 ? usedWithSales / sales : null,
    opening: first ? { at: first.countedAt, value: countValue(first.lines, first.batches).total } : null,
    closing: last ? { at: last.countedAt, value: countValue(last.lines, last.batches).total } : null,
  };
}

/** Invoices dated in the range (the date printed on them, else the day they were uploaded): what was bought. */
export function purchasesIn(uploads: { kind: string; docDate: string; total: number }[], range: DayRange): { total: number; invoices: number } {
  const list = uploads.filter((u) => u.kind === 'invoice' && inRange(u.docDate, range));
  return { total: Math.round(list.reduce((s, u) => s + u.total, 0) * 100) / 100, invoices: list.length };
}

/** Waste logged for days in the range, at its cost when logged. */
export function wasteIn(entries: { loggedAt: string; amount: number; unitCost: number }[], range: DayRange): { total: number; entries: number } {
  const list = entries.filter((w) => inRange(dayOfIso(w.loggedAt), range));
  return { total: Math.round(list.reduce((s, w) => s + Math.round(w.amount * w.unitCost * 100) / 100, 0) * 100) / 100, entries: list.length };
}

/** Months with anything in them (a count, an invoice or sales report, waste), newest first. */
export function activeMonths(counts: InventoryCount[], uploads: { docDate: string }[] = [], waste: { loggedAt: string }[] = []): string[] {
  const months = new Set<string>([
    ...counts.map((c) => monthOf(c.countedAt)),
    ...uploads.map((u) => u.docDate.slice(0, 7)),
    ...waste.map((w) => monthOf(w.loggedAt)),
  ]);
  return [...months].sort().reverse();
}
