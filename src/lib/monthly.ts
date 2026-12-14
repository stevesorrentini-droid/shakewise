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

export interface MonthSummary {
  month: string;
  /** Counts taken in the month, oldest first. */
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

export function monthSummary(counts: InventoryCount[], month: string, cocktails: SavedCocktail[], items: PriceItem[]): MonthSummary {
  const byDate = [...counts].sort((a, b) => a.countedAt.localeCompare(b.countedAt));
  const cocktailById = new Map(cocktails.map((c) => [c.id, c]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const inMonth = byDate.filter((c) => monthOf(c.countedAt) === month);
  let periods = 0;
  let used = 0;
  let sales = 0;
  let usedWithSales = 0;
  let periodsWithoutSales = 0;
  for (let i = 1; i < byDate.length; i++) {
    const current = byDate[i];
    if (monthOf(current.countedAt) !== month) continue;
    periods += 1;
    const out = Math.max(0, usageBetween(byDate[i - 1], current).reduce((s, u) => s + u.used * u.cost, 0));
    const sold = current.sales.reduce((s, l) => s + Math.max(0, l.sold) * (priceOf(l.key, cocktailById, itemById) ?? 0), 0);
    used += out;
    if (sold > 0) {
      sales += sold;
      usedWithSales += out;
    } else periodsWithoutSales += 1;
  }
  const firstIndex = byDate.findIndex((c) => monthOf(c.countedAt) === month);
  // The month opens on the count before its first one: that's where its first period starts.
  const first = firstIndex > 0 ? byDate[firstIndex - 1] : inMonth[0];
  const last = inMonth[inMonth.length - 1];
  return {
    month,
    counts: inMonth,
    periods,
    used,
    sales,
    usedWithSales,
    periodsWithoutSales,
    pct: sales > 0 && usedWithSales > 0.005 ? usedWithSales / sales : null,
    opening: first ? { at: first.countedAt, value: countValue(first.lines).total } : null,
    closing: last ? { at: last.countedAt, value: countValue(last.lines).total } : null,
  };
}
