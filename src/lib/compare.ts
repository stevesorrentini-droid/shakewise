/**
 * Compare: beverage cost % by month, quarter or year, for all drinks or one category, and where the
 * money went (what was used, by category). A period runs count to count; it falls in the month,
 * quarter or year of the count that closes it, as on the month card (lib/monthly.ts).
 *
 * A category's % is what went out of its bottles over what its drinks sold for. A bottle sold on its
 * own is its category's; a cocktail's price is shared out by what its bottles cost (a Negroni is
 * part gin, part Campari, part vermouth). Pure functions only.
 */
import type { SavedCocktail } from './cocktails';
import { expectedUsage, usageBetween, type InventoryCount } from './inventory';
import { priceOf } from './pass';
import type { PriceCategory, PriceItem } from './price-list';
import { monthCost, monthSalesTotal, type MonthTotals } from './month-totals';

export type Grain = 'month' | 'quarter' | 'year';
export type CategoryPick = 'all' | PriceCategory;
export const CATEGORIES: PriceCategory[] = ['spirit', 'wine', 'sake', 'beer'];

type Amounts = Record<CategoryPick, number>;
const zero = (): Amounts => ({ all: 0, spirit: 0, wine: 0, sake: 0, beer: 0 });

export interface Bucket {
  /** 2026-11, 2026-Q4 or 2026 */
  key: string;
  label: string;
  /** What went out of the bottles, at cost, in every period. */
  used: Amounts;
  /** What went out in periods that have sales: the top of the %. */
  usedWithSales: Amounts;
  /** What the drinks sold for, shared out by category. */
  sales: Amounts;
  periods: number;
  periodsWithoutSales: number;
  /** Months in it whose numbers came from the bar's own sheet (month totals), not counts. */
  sheetMonths?: number;
}

/** The month, quarter or year a count falls in (in the viewer's time zone). */
export function bucketOf(iso: string, grain: Grain): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  if (grain === 'year') return String(y);
  if (grain === 'quarter') return `${y}-Q${Math.floor(d.getMonth() / 3) + 1}`;
  return `${y}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** "Nov 2026", "Q4 2026", "2026" */
export function bucketLabel(key: string): string {
  if (/^\d{4}$/.test(key)) return key;
  const q = key.match(/^(\d{4})-Q(\d)$/);
  if (q) return `Q${q[2]} ${q[1]}`;
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

/** A drink's sale price, shared out by category: by its own category, or a cocktail by what its bottles cost. */
function salesByCategory(count: InventoryCount, cocktails: SavedCocktail[], items: PriceItem[]): Amounts {
  const cocktailById = new Map(cocktails.map((c) => [c.id, c]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const out = zero();
  for (const line of count.sales) {
    const revenue = Math.max(0, line.sold) * (priceOf(line.key, cocktailById, itemById) ?? 0);
    if (revenue <= 0) continue;
    out.all += revenue;
    const costByCategory = zero();
    for (const [id, units] of expectedUsage([line], cocktails, items)) {
      const item = itemById.get(id);
      if (item) costByCategory[item.category] += units * item.cost;
    }
    const costTotal = CATEGORIES.reduce((s, c) => s + costByCategory[c], 0);
    if (costTotal > 0) for (const c of CATEGORIES) out[c] += (revenue * costByCategory[c]) / costTotal;
  }
  return out;
}

/** Every month, quarter or year with a period ending in it, oldest first. `counts` in any order. */
export function compareBuckets(counts: InventoryCount[], cocktails: SavedCocktail[], items: PriceItem[], grain: Grain): Bucket[] {
  const byDate = [...counts].sort((a, b) => a.countedAt.localeCompare(b.countedAt));
  const buckets = new Map<string, Bucket>();
  for (let i = 1; i < byDate.length; i++) {
    const current = byDate[i];
    const key = bucketOf(current.countedAt, grain);
    const b =
      buckets.get(key) ??
      ({ key, label: bucketLabel(key), used: zero(), usedWithSales: zero(), sales: zero(), periods: 0, periodsWithoutSales: 0 } as Bucket);
    buckets.set(key, b);
    b.periods += 1;
    const used = zero();
    for (const u of usageBetween(byDate[i - 1], current)) {
      const line = current.lines.find((l) => l.itemId === u.itemId);
      const value = u.used * u.cost;
      used.all += value;
      if (line) used[line.category] += value;
    }
    const sales = salesByCategory(current, cocktails, items);
    for (const k of Object.keys(used) as CategoryPick[]) {
      b.used[k] += used[k];
      b.sales[k] += sales[k];
      if (sales.all > 0) b.usedWithSales[k] += used[k];
    }
    if (sales.all <= 0) b.periodsWithoutSales += 1;
  }
  return [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** Beverage cost for a bucket and category, or null with no sales (or nothing used) to go on. */
export function costPct(b: Bucket, category: CategoryPick): number | null {
  const sales = b.sales[category];
  const used = Math.max(0, b.usedWithSales[category]);
  return sales > 0.005 && used > 0.005 ? used / sales : null;
}

/** What was used, by category, largest first, with each one's share of the whole. */
export function usedShares(b: Bucket): { category: PriceCategory; value: number; share: number }[] {
  const total = CATEGORIES.reduce((s, c) => s + Math.max(0, b.used[c]), 0);
  if (total <= 0) return [];
  return CATEGORIES.map((c) => ({ category: c, value: Math.max(0, b.used[c]), share: Math.max(0, b.used[c]) / total }))
    .filter((x) => x.value > 0.005)
    .sort((a, b) => b.value - a.value);
}

/**
 * A month from the bar's own sheet: its cost (opening + purchases − closing − other out) and its sales.
 * Its cost isn't split by category (the sheet doesn't say), so it only counts toward All drinks;
 * its sales by category still show where the money came from.
 */
export function sheetBucket(t: MonthTotals): Bucket {
  const cost = Math.max(0, monthCost(t));
  const total = monthSalesTotal(t);
  const used = { ...zero(), all: cost };
  return {
    key: t.month,
    label: bucketLabel(t.month),
    used,
    usedWithSales: total > 0 ? { ...used } : zero(),
    sales: { all: total, spirit: t.sales.spirit, wine: t.sales.wine, sake: 0, beer: t.sales.beer },
    periods: 1,
    periodsWithoutSales: total > 0 ? 0 : 1,
    sheetMonths: 1,
  };
}

/**
 * compareBuckets with the months entered from a sheet. A month with a sheet uses the sheet's numbers
 * in place of whatever counts ended in it (the sheet is the bar's own close for that month); the
 * rest come from counts. Quarters and years add their months up.
 */
export function compareWithSheets(counts: InventoryCount[], cocktails: SavedCocktail[], items: PriceItem[], grain: Grain, sheets: MonthTotals[]): Bucket[] {
  if (sheets.length === 0) return compareBuckets(counts, cocktails, items, grain);
  const months = new Map(compareBuckets(counts, cocktails, items, 'month').map((b) => [b.key, b]));
  for (const t of sheets) months.set(t.month, sheetBucket(t));
  const byKey = new Map<string, Bucket>();
  for (const m of months.values()) {
    const [y, mo] = m.key.split('-').map(Number);
    const key = grain === 'month' ? m.key : grain === 'year' ? String(y) : `${y}-Q${Math.floor((mo - 1) / 3) + 1}`;
    const b =
      byKey.get(key) ??
      ({ key, label: bucketLabel(key), used: zero(), usedWithSales: zero(), sales: zero(), periods: 0, periodsWithoutSales: 0, sheetMonths: 0 } as Bucket);
    byKey.set(key, b);
    for (const k of Object.keys(b.used) as CategoryPick[]) {
      b.used[k] += m.used[k];
      b.usedWithSales[k] += m.usedWithSales[k];
      b.sales[k] += m.sales[k];
    }
    b.periods += m.periods;
    b.periodsWithoutSales += m.periodsWithoutSales;
    b.sheetMonths = (b.sheetMonths ?? 0) + (m.sheetMonths ?? 0);
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}
