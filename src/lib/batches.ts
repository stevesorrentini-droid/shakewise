/**
 * House-made ingredients and batches: a syrup, infusion, cordial or batched cocktail made from
 * your bottles, with a yield ("makes 1 L"). Used in cocktails like a bottle, costed per ml, and
 * its cost follows the price list. A house-made recipe uses bottles, never another house-made
 * recipe, so costs can never loop. Pure functions only.
 */
import { ozToMl, unitCostFor, type IngredientUnit } from './costing';
import { unitPriceOf, type PriceItem } from './price-list';
import { parseAmount } from './parse';
import type { IngredientRow, SavedCocktail } from './cocktails';

export const YIELD_UNITS = ['ml', 'L', 'oz', 'qt'] as const;
export type YieldUnit = (typeof YIELD_UNITS)[number];

/** On a cocktail record, marks it as house-made and says how much one batch makes. Text as typed. */
export interface BatchInfo {
  yieldAmount: string;
  yieldUnit: YieldUnit;
}

const ML_PER: Record<YieldUnit, number> = { ml: 1, L: 1000, oz: ozToMl(1), qt: 946.353 };

export function cleanBatch(raw: unknown): BatchInfo | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  return {
    yieldAmount: typeof r.yieldAmount === 'string' ? r.yieldAmount.slice(0, 20) : '',
    yieldUnit: (YIELD_UNITS as readonly string[]).includes(r.yieldUnit as string) ? (r.yieldUnit as YieldUnit) : 'L',
  };
}

export const isBatch = (c: Pick<SavedCocktail, 'batch'>): boolean => Boolean(c.batch);

/** One batch's yield in ml, or null when it isn't a positive amount yet. */
export function yieldMl(b: BatchInfo | undefined): number | null {
  if (!b) return null;
  const n = parseAmount(b.yieldAmount);
  return n !== null && n > 0 ? n * ML_PER[b.yieldUnit] : null;
}

export interface BatchCost {
  id: string;
  name: string;
  /** What one batch costs to make. Null until every ingredient has a price. */
  cost: number | null;
  yieldMl: number | null;
}

/** Cost per ml, when both the batch cost and its yield are known. */
export function costPerMl(b: BatchCost | undefined): number | null {
  return b && b.cost !== null && b.yieldMl ? b.cost / b.yieldMl : null;
}

/** A row priced from the price list (linked bottle). House-made rows inside a batch are not followed. */
function bottleRow(r: IngredientRow, items: Map<string, PriceItem>): IngredientRow {
  const item = r.priceItemId ? items.get(r.priceItemId) : undefined;
  if (!item) return r;
  const unit = unitPriceOf(item);
  return { ...r, price: String(unit.cost), size: String(unit.sizeMl), buyUnit: 'ml' };
}

/** What one row costs, or null when it's incomplete or can't be converted (e.g. dashes of a bottle sold by the ml are fine; "each" of a liquid isn't). */
export function costOfRow(r: IngredientRow): number | null {
  const qty = parseAmount(r.quantity);
  const price = parseAmount(r.price);
  const size = parseAmount(r.size);
  if (qty === null || price === null || size === null) return null;
  try {
    return qty * unitCostFor(price, size, r.buyUnit, r.unit as IngredientUnit);
  } catch {
    return null;
  }
}

/** Every house-made recipe's cost and yield, keyed by id, from the current price list. */
export function batchCosts(cocktails: SavedCocktail[], items: Map<string, PriceItem>): Map<string, BatchCost> {
  const out = new Map<string, BatchCost>();
  for (const c of cocktails) {
    if (!isBatch(c)) continue;
    const rows = c.rows.filter((r) => r.name.trim() || r.quantity.trim() || r.price.trim());
    const costs = rows.map((r) => (r.batchId ? null : costOfRow(bottleRow(r, items))));
    const cost = costs.length > 0 && costs.every((x) => x !== null) ? costs.reduce((a, b) => a + (b as number), 0) : null;
    out.set(c.id, { id: c.id, name: c.name.trim() || 'House-made', cost, yieldMl: yieldMl(c.batch) });
  }
  return out;
}

/**
 * A row with its current price: a linked bottle uses the price list; a linked house-made recipe
 * uses its batch cost over its yield. Unlinked rows (or links to something removed) keep what was typed.
 */
export function linkedRow(r: IngredientRow, items: Map<string, PriceItem>, batches: Map<string, BatchCost> = new Map()): IngredientRow {
  if (r.batchId) {
    const b = batches.get(r.batchId);
    if (!b) return r;
    // An incomplete batch has no cost yet: the row is incomplete too, rather than priced wrong.
    if (b.cost === null || !b.yieldMl) return { ...r, price: '', size: b.yieldMl ? String(b.yieldMl) : r.size, buyUnit: 'ml' };
    return { ...r, price: String(b.cost), size: String(b.yieldMl), buyUnit: 'ml' };
  }
  return bottleRow(r, items);
}

/** How many ml of a liquid a row uses (oz or ml); 0 for dashes and "each". */
export function rowLiquidMl(r: Pick<IngredientRow, 'quantity' | 'unit'>): number {
  const qty = parseAmount(r.quantity);
  if (qty === null || qty <= 0) return 0;
  if (r.unit === 'oz') return ozToMl(qty);
  if (r.unit === 'ml') return qty;
  return 0;
}
