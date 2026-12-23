/**
 * Inventory: what's on the shelf, what it's worth, what to order, and what went missing.
 * Pure functions (no React, no database) so every number is unit-tested on its own.
 *
 * Everything is counted in the unit the venue buys in ("buy units"): bottles for spirits,
 * wine and sake; kegs for draft beer; cases for canned or bottled beer.
 */
import { ozToMl } from './costing';
import type { IngredientRow, SavedCocktail } from './cocktails';
import { rowLiquidMl, yieldMl } from './batches';
import { pourOf, soldByTheUnit } from './menu-check';
import type { PriceCategory, PriceItem } from './price-list';
import { parseAmount } from './parse';

/** One bottle (or keg, or case) on a count, with the price-list details as they were that day. */
export interface CountLine {
  itemId: string;
  name: string;
  category: PriceCategory;
  type: string;
  format: PriceItem['format'];
  sizeMl: number;
  unitsPerCase: number | null;
  /** Cost per buy unit on the day of the count. */
  cost: number;
  /** Unopened bottles, kegs or cases. */
  full: number;
  /** The open one: tenths of a bottle or keg (0-0.9), or loose cans/bottles for a case. */
  partial: number;
  /** Buy units received since the last count (deliveries). */
  received: number;
}

/** Drinks sold between the previous count and this one, for variance. */
export interface SaleLine {
  /** cocktail:<id> or item:<id>, like the Menu check-up lines. */
  key: string;
  name: string;
  sold: number;
}

/**
 * A batch on a count: a house-made recipe (syrup, infusion, cordial) or a cocktail batched for
 * service, counted like a bottle: whole batches (or containers) plus tenths of the open one.
 * What went into it is kept as it was that day, so an old count doesn't change with the recipe.
 */
export interface BatchCountLine {
  /** recipe:<cocktail id>, or plan:<cocktail id>:<plan id> for a batch from the Batches tab. */
  key: string;
  name: string;
  /** "Makes 1 L", "1 L bottle · 20% water". */
  detail: string;
  /** ml in one batch (or one container). */
  yieldMl: number;
  /** What one batch cost to make that day; 0 when an ingredient had no price yet. */
  cost: number;
  full: number;
  /** Tenths of the open one (0-0.9). */
  partial: number;
  /** The bottles in one batch, in buy units: liquor that's still on hand while the batch is. */
  parts: { itemId: string; units: number }[];
}

export interface InventoryCount {
  id: string;
  countedAt: string;
  /** When it was saved: the deliveries after this fill in the next count's Received. */
  savedAt?: string;
  note: string;
  lines: CountLine[];
  sales: SaleLine[];
  /** Batches counted (missing on counts saved before batches could be counted). */
  batches?: BatchCountLine[];
  /** Who saved it. In a shared venue, Staff change only their own counts. */
  userId?: string;
}

export const TENTHS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9] as const;

/** Cases are counted as full cases plus loose cans; bottles and kegs as full plus tenths. */
export function countsLooseUnits(line: Pick<CountLine, 'format' | 'unitsPerCase'>): boolean {
  return line.format === 'case' && (line.unitsPerCase ?? 0) > 0;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** How much is on hand, in buy units: 3 bottles + 0.4 = 3.4; 2 cases + 6 of 24 cans = 2.25. */
export function onHand(line: Pick<CountLine, 'full' | 'partial' | 'format' | 'unitsPerCase'>): number {
  const full = Math.max(0, line.full || 0);
  const partial = Math.max(0, line.partial || 0);
  if (countsLooseUnits(line)) return round4(full + partial / (line.unitsPerCase as number));
  return round4(full + Math.min(partial, 0.9));
}

export function lineValue(line: CountLine): number {
  return onHand(line) * line.cost;
}

/** How many batches are on hand: 2 full + 0.5 = 2.5. */
export function batchOnHand(b: Pick<BatchCountLine, 'full' | 'partial'>): number {
  return round4(Math.max(0, b.full || 0) + Math.min(Math.max(0, b.partial || 0), 0.9));
}

export function batchValue(b: BatchCountLine): number {
  return batchOnHand(b) * b.cost;
}

/** The liquor sitting in a count's batches, per bottle, in buy units. */
export function inBatches(batches: BatchCountLine[] = []): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of batches) {
    const have = batchOnHand(b);
    if (have === 0) continue;
    for (const p of b.parts) out.set(p.itemId, (out.get(p.itemId) ?? 0) + have * p.units);
  }
  for (const [id, units] of out) out.set(id, round4(units));
  return out;
}

export interface CountValue {
  /** Bottles plus batches. */
  total: number;
  byCategory: { category: PriceCategory; value: number; items: number }[];
  /** What the batches on hand are worth (0 when none were counted). */
  batches: number;
}

const CATEGORY_ORDER: PriceCategory[] = ['spirit', 'wine', 'sake', 'beer'];

/** What the shelf is worth, in total and by category (categories with nothing counted are left out). */
export function countValue(lines: CountLine[], batches: BatchCountLine[] = []): CountValue {
  const byCategory = CATEGORY_ORDER.map((category) => {
    const these = lines.filter((l) => l.category === category);
    return { category, value: these.reduce((s, l) => s + lineValue(l), 0), items: these.length };
  }).filter((c) => c.items > 0);
  const inBatch = batches.reduce((s, b) => s + batchValue(b), 0);
  return { total: byCategory.reduce((s, c) => s + c.value, 0) + inBatch, byCategory, batches: inBatch };
}

/** A blank count line for a bottle on the price list. */
export function lineFor(item: PriceItem): CountLine {
  return {
    itemId: item.id,
    name: item.name,
    category: item.category,
    type: item.type,
    format: item.format,
    sizeMl: item.size_ml,
    unitsPerCase: item.units_per_case,
    cost: item.cost,
    full: 0,
    partial: 0,
    received: 0,
  };
}

export interface OrderLine {
  itemId: string;
  name: string;
  category: PriceCategory;
  format: PriceItem['format'];
  onHand: number;
  par: number;
  /** Whole buy units to order to get back to par. */
  order: number;
  cost: number;
}

/** Everything below par, and how many to order (whole bottles, kegs or cases, rounded up). */
export function orderList(lines: CountLine[], parById: Map<string, number | null | undefined>): OrderLine[] {
  const out: OrderLine[] = [];
  for (const line of lines) {
    const par = parById.get(line.itemId);
    if (par === null || par === undefined || par <= 0) continue;
    const have = onHand(line);
    // A hair of tolerance so 1.9 + 0.1 counts as 2, not "order 1".
    const order = Math.ceil(par - have - 1e-9);
    if (order > 0) {
      out.push({ itemId: line.itemId, name: line.name, category: line.category, format: line.format, onHand: have, par, order, cost: line.cost });
    }
  }
  return out.sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.name.localeCompare(b.name));
}

export interface Usage {
  itemId: string;
  name: string;
  start: number;
  received: number;
  end: number;
  /** start + received − end, in buy units. */
  used: number;
  cost: number;
  /** Of start and end, how much was in batches rather than in the bottle. */
  startInBatches: number;
  endInBatches: number;
}

/**
 * What each bottle actually went down by between two counts: start + received − end. Liquor in a
 * counted batch is still on hand: 2 L of margarita batch made Thursday isn't "used" by Friday's count.
 * Only bottles on both counts are compared; one added since the last count has no starting point.
 */
export function usageBetween(previous: InventoryCount, current: InventoryCount): Usage[] {
  const before = new Map(previous.lines.map((l) => [l.itemId, l]));
  const batchedBefore = inBatches(previous.batches);
  const batchedNow = inBatches(current.batches);
  return current.lines
    .filter((l) => before.has(l.itemId))
    .map((l) => {
      const startInBatches = batchedBefore.get(l.itemId) ?? 0;
      const endInBatches = batchedNow.get(l.itemId) ?? 0;
      const start = round4(onHand(before.get(l.itemId)!) + startInBatches);
      const end = round4(onHand(l) + endInBatches);
      const received = Math.max(0, l.received || 0);
      return { itemId: l.itemId, name: l.name, start, received, end, used: round4(start + received - end), cost: l.cost, startInBatches, endInBatches };
    });
}

/** Size of one buy unit in ml: the bottle or keg, or the whole case. */
export function buyUnitMl(item: Pick<PriceItem, 'format' | 'size_ml' | 'units_per_case'>): number {
  return item.format === 'case' && item.units_per_case ? item.size_ml * item.units_per_case : item.size_ml;
}

/** ml of a linked bottle that one cocktail ingredient pours. Dashes don't count; "each" from a case is one can. */
export function rowMl(r: IngredientRow, item: PriceItem): number {
  const qty = parseAmount(r.quantity);
  if (qty === null || qty <= 0) return 0;
  if (r.unit === 'oz') return ozToMl(qty);
  if (r.unit === 'ml') return qty;
  if (r.unit === 'each') return qty * item.size_ml;
  return 0;
}

/**
 * What the drinks sold should have used, per bottle, in buy units. Cocktails use their linked
 * ingredients; bottles sold on their own use the Menu check-up pour (or one can or bottle of beer).
 */
export function expectedUsage(sales: SaleLine[], cocktails: SavedCocktail[], items: PriceItem[]): Map<string, number> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const cocktailById = new Map(cocktails.map((c) => [c.id, c]));
  const ml = new Map<string, number>();
  const add = (id: string, amount: number) => ml.set(id, (ml.get(id) ?? 0) + amount);
  for (const sale of sales) {
    const sold = Math.max(0, sale.sold || 0);
    if (sold === 0) continue;
    const [kind, id] = sale.key.split(':');
    if (kind === 'cocktail') {
      for (const r of cocktailById.get(id)?.rows ?? []) {
        const item = r.priceItemId ? byId.get(r.priceItemId) : undefined;
        if (item) add(item.id, rowMl(r, item) * sold);
        // A house-made ingredient: its share of each bottle in the batch (1 oz of a 1 L syrup is 2.96% of it).
        const batch = r.batchId ? cocktailById.get(r.batchId) : undefined;
        const made = batch ? yieldMl(batch.batch) : null;
        if (batch && made) {
          const share = rowLiquidMl(r) / made;
          for (const br of batch.rows) {
            const inBatch = br.priceItemId ? byId.get(br.priceItemId) : undefined;
            if (inBatch) add(inBatch.id, rowMl(br, inBatch) * share * sold);
          }
        }
      }
    } else if (kind === 'item') {
      const item = byId.get(id);
      if (!item) continue;
      add(item.id, (soldByTheUnit(item) ? item.size_ml : ozToMl(pourOf(item))) * sold);
    }
  }
  const units = new Map<string, number>();
  for (const [id, amount] of ml) units.set(id, round4(amount / buyUnitMl(byId.get(id)!)));
  return units;
}

export interface VarianceLine {
  itemId: string;
  name: string;
  used: number;
  expected: number;
  /** Logged on the Waste log in this period (to the kitchen, spilled, broken…), in buy units. */
  wasted: number;
  /** used − expected − wasted, in buy units. Positive: more went out than sales and the waste log explain (pour heavy, unlogged comps or spills, theft). */
  gap: number;
  /** gap × cost. */
  gapValue: number;
  /** gap ÷ expected, when anything was expected. */
  gapPct: number | null;
}

/** Where the money went: actual use vs what sales and logged waste explain, biggest dollar gap first. */
export function variance(usage: Usage[], expected: Map<string, number>, wasted: Map<string, number> = new Map()): VarianceLine[] {
  return usage
    .map((u) => {
      const exp = expected.get(u.itemId) ?? 0;
      const waste = wasted.get(u.itemId) ?? 0;
      const gap = round4(u.used - exp - waste);
      return { itemId: u.itemId, name: u.name, used: u.used, expected: exp, wasted: waste, gap, gapValue: gap * u.cost, gapPct: exp > 0 ? gap / exp : null };
    })
    .sort((a, b) => b.gapValue - a.gapValue || a.name.localeCompare(b.name));
}

export interface VarianceSummary {
  usedValue: number;
  expectedValue: number;
  /** Logged waste, at the count's cost. */
  wastedValue: number;
  gapValue: number;
}

export function summarizeVariance(lines: VarianceLine[], costById: Map<string, number>): VarianceSummary {
  const usedValue = lines.reduce((s, l) => s + l.used * (costById.get(l.itemId) ?? 0), 0);
  const expectedValue = lines.reduce((s, l) => s + l.expected * (costById.get(l.itemId) ?? 0), 0);
  const wastedValue = lines.reduce((s, l) => s + (l.wasted ?? 0) * (costById.get(l.itemId) ?? 0), 0);
  return { usedValue, expectedValue, wastedValue, gapValue: usedValue - expectedValue - wastedValue };
}

/** "3.4 bottles", "1 keg", "2.25 cases". */
export function formatUnits(n: number, format: PriceItem['format']): string {
  const word = format === 'keg' ? 'keg' : format === 'case' ? 'case' : 'bottle';
  const shown = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  return `${shown} ${word}${Math.abs(n) === 1 ? '' : 's'}`;
}

/** Labels for category headings on the count sheet. */
export const INVENTORY_CATEGORY_LABEL: Record<PriceCategory, string> = { spirit: 'Spirits', wine: 'Wine', sake: 'Sake', beer: 'Beer' };
