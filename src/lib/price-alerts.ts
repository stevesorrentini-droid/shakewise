/**
 * Price-rise alerts: after an invoice or import raises what bottles cost, which drinks on the
 * menu went over their target cost %, and the price that fixes each. Pure functions only.
 */
import { cocktailLine, priceItemLine, type MenuLine } from './menu-check';
import { unitPriceOf, type PriceItem } from './price-list';
import type { SavedCocktail } from './cocktails';
import { batchCosts, costPerMl as batchCostPerMl, isBatch } from './batches';

/** A bottle whose cost went up. Costs are per bottle, keg, or one can of a case. */
export interface PriceRise {
  id: string;
  name: string;
  before: number;
  after: number;
}

export interface PriceAlert {
  before: MenuLine;
  after: MenuLine;
  /** Names of the bottles whose rise caused this. */
  causes: string[];
  /** It was on target (or had no price) before this invoice. */
  newlyOver: boolean;
}

export interface PriceAlertReport {
  rises: PriceRise[];
  /** Drinks over target after the rise, newly over first, then highest cost % first. */
  overTarget: PriceAlert[];
  /** Drinks that cost more now but are still on target. */
  stillOnTarget: number;
  /** Drinks that cost more now but have no menu price to check against. */
  noMenuPrice: number;
}

/** Cost per ml, so a bigger bottle at a higher price isn't called a rise. */
function costPerMl(item: PriceItem): number | null {
  const unit = unitPriceOf(item);
  return unit.sizeMl > 0 && unit.cost >= 0 ? unit.cost / unit.sizeMl : null;
}

/** The price list after saving: each updated bottle replaces the one with its id. */
export function applyUpdates(before: PriceItem[], updated: PriceItem[]): PriceItem[] {
  const byId = new Map(updated.map((u) => [u.id, u]));
  return before.map((item) => byId.get(item.id) ?? item);
}

export function priceRiseReport(before: PriceItem[], after: PriceItem[], cocktails: SavedCocktail[]): PriceAlertReport {
  const beforeById = new Map(before.map((i) => [i.id, i]));
  const afterById = new Map(after.map((i) => [i.id, i]));

  const rises: PriceRise[] = [];
  for (const item of after) {
    const old = beforeById.get(item.id);
    if (!old) continue;
    const was = costPerMl(old);
    const now = costPerMl(item);
    // Rounding noise (a cent on a keg) is not a rise.
    if (was === null || now === null || now <= was * 1.0001) continue;
    rises.push({ id: item.id, name: item.name, before: unitPriceOf(old).cost, after: unitPriceOf(item).cost });
  }
  const risen = new Map(rises.map((r) => [r.id, r.name]));

  const affected: PriceAlert[] = [];
  for (const r of rises) {
    const was = beforeById.get(r.id) as PriceItem;
    const now = afterById.get(r.id) as PriceItem;
    affected.push(alertFor(priceItemLine(was), priceItemLine(now), [r.name]));
  }
  // House-made recipes cost more when a bottle in them did: the drinks using them are affected too.
  const batchesBefore = batchCosts(cocktails, beforeById);
  const batchesAfter = batchCosts(cocktails, afterById);
  const risenBatches = new Map<string, string>();
  for (const c of cocktails) {
    if (!isBatch(c)) continue;
    const was = batchCostPerMl(batchesBefore.get(c.id));
    const now = batchCostPerMl(batchesAfter.get(c.id));
    if (was !== null && now !== null && now > was * 1.0001) risenBatches.set(c.id, c.name.trim() || 'House-made');
  }
  for (const c of cocktails) {
    if (isBatch(c)) continue; // made, not sold: its drinks are what get checked
    const causes = [
      ...new Set(
        c.rows
          .map((row) => (row.priceItemId ? risen.get(row.priceItemId) : row.batchId ? risenBatches.get(row.batchId) : undefined))
          .filter(Boolean),
      ),
    ] as string[];
    if (causes.length === 0) continue;
    affected.push(alertFor(cocktailLine(c, beforeById, batchesBefore), cocktailLine(c, afterById, batchesAfter), causes));
  }

  const overTarget = affected
    .filter((a) => a.after.status === 'over')
    .sort((a, b) => Number(b.newlyOver) - Number(a.newlyOver) || (b.after.pct ?? 0) - (a.after.pct ?? 0) || a.after.name.localeCompare(b.after.name));
  return {
    rises,
    overTarget,
    stillOnTarget: affected.filter((a) => a.after.status === 'on').length,
    noMenuPrice: affected.filter((a) => a.after.status === 'no_price').length,
  };
}

function alertFor(before: MenuLine, after: MenuLine, causes: string[]): PriceAlert {
  return { before, after, causes, newlyOver: before.status !== 'over' };
}
