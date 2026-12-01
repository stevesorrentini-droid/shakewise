import type { SupabaseClient } from '@supabase/supabase-js';

export type PriceCategory = 'spirit' | 'wine' | 'sake' | 'beer';

/** How it's bought: one bottle, a draft keg, or a case of bottles/cans. */
export type PriceFormat = 'bottle' | 'keg' | 'case';

/** One saved item on a venue's price list. Matches the price_items table. */
export interface PriceItem {
  id: string;
  name: string;
  category: PriceCategory;
  type: string;
  format: PriceFormat;
  /** Bottle or keg size; for a case, the size of ONE bottle/can. */
  size_ml: number;
  /** What you pay: per bottle, per keg, or per case. */
  cost: number;
  /** Only for a case. */
  units_per_case: number | null;
}

export type PriceItemInput = Omit<PriceItem, 'id'> & { id?: string };

/**
 * Checks a bottle before saving. Returns a message for the screen, or null when it's fine.
 * The database has the same rules, so a bad save fails even if this check is skipped.
 */
export function validatePriceItem(input: PriceItemInput): string | null {
  const name = input.name.trim();
  if (name.length === 0) return 'Give the bottle a name.';
  if (name.length > 120) return 'Bottle name is too long (120 characters max).';
  if (input.type.trim().length > 60) return 'Type is too long (60 characters max).';
  if (!['spirit', 'wine', 'sake', 'beer'].includes(input.category)) return 'Pick spirits, wine, sake or beer.';
  if (!['bottle', 'keg', 'case'].includes(input.format)) return 'Pick how it is bought.';
  if (input.category !== 'beer' && input.format !== 'bottle') return 'Only beer can be a keg or a case.';
  if (!Number.isFinite(input.size_ml) || input.size_ml <= 0) return 'Size must be more than zero.';
  if (input.size_ml > 70000) return 'That size looks too big.';
  if (!Number.isFinite(input.cost) || input.cost < 0) return "Cost can't be negative.";
  if (input.cost > 100000) return 'That cost looks too high.';
  if (input.format === 'case') {
    const units = input.units_per_case;
    if (units === null || !Number.isInteger(units) || units < 1) return 'Enter how many bottles or cans are in the case.';
    if (units > 500) return 'That case size looks too big.';
  }
  return null;
}

/** Cleans up what was typed before it's saved: trims text, rounds cost to cents. */
export function normalizePriceItem(input: PriceItemInput): PriceItemInput {
  return {
    ...input,
    name: input.name.trim(),
    type: input.type.trim(),
    cost: Math.round(input.cost * 100) / 100,
    units_per_case: input.format === 'case' ? input.units_per_case : null,
  };
}

/**
 * Price and size of ONE pourable unit: the bottle, the keg, or a single can from a case.
 * Used when a cocktail ingredient is linked to a price-list item.
 */
export function unitPriceOf(item: Pick<PriceItem, 'format' | 'cost' | 'size_ml' | 'units_per_case'>): {
  cost: number;
  sizeMl: number;
} {
  if (item.format === 'case' && item.units_per_case) {
    return { cost: item.cost / item.units_per_case, sizeMl: item.size_ml };
  }
  return { cost: item.cost, sizeMl: item.size_ml };
}

/** Database row -> PriceItem (numbers come back as strings from numeric columns). */
function toItem(row: Record<string, unknown>): PriceItem {
  return {
    ...(row as unknown as PriceItem),
    format: ((row.format as PriceFormat | undefined) ?? 'bottle'),
    size_ml: Number(row.size_ml),
    cost: Number(row.cost),
    units_per_case: row.units_per_case == null ? null : Number(row.units_per_case),
  };
}

const COLUMNS = 'id, name, category, type, format, size_ml, cost, units_per_case';

/**
 * Turns database errors into messages a bar manager can act on.
 * A missing column or table means the app was deployed before the database was updated:
 * the data is safe, it just can't be read until the update runs.
 */
export function friendlyDbError(message: string): string {
  if (/column .* does not exist|relation .* does not exist|could not find the .* column/i.test(message)) {
    return 'Shakewise is being updated. Your saved prices are safe. Try again in a few minutes.';
  }
  if (/permission denied/i.test(message)) {
    return "Your account can't reach saved prices right now. Try signing out and back in.";
  }
  if (/failed to fetch|network/i.test(message)) {
    return 'No connection. Check your internet and try again.';
  }
  return message;
}

export async function listPriceItems(db: SupabaseClient): Promise<PriceItem[]> {
  const { data, error } = await db.from('price_items').select(COLUMNS).order('type').order('name');
  if (error) throw new Error(friendlyDbError(error.message));
  return (data ?? []).map(toItem);
}

/** Adds a new bottle, or updates it when it already has an id. Returns the saved row. */
export async function savePriceItem(db: SupabaseClient, input: PriceItemInput): Promise<PriceItem> {
  const problem = validatePriceItem(input);
  if (problem) throw new Error(problem);
  const { id, ...fields } = normalizePriceItem(input);
  const query = id
    ? db.from('price_items').update(fields).eq('id', id).select(COLUMNS).single()
    : db.from('price_items').insert(fields).select(COLUMNS).single();
  const { data, error } = await query;
  if (error) throw new Error(friendlyDbError(error.message));
  return toItem(data);
}

export async function deletePriceItem(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('price_items').delete().eq('id', id);
  if (error) throw new Error(friendlyDbError(error.message));
}
