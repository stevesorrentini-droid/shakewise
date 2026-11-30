import type { SupabaseClient } from '@supabase/supabase-js';

/** One saved bottle on a venue's price list. Matches the price_items table. */
export interface PriceItem {
  id: string;
  name: string;
  category: 'spirit' | 'wine' | 'sake';
  type: string;
  size_ml: number;
  cost: number;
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
  if (!['spirit', 'wine', 'sake'].includes(input.category)) return 'Pick spirits, wine or sake.';
  if (!Number.isFinite(input.size_ml) || input.size_ml <= 0) return 'Bottle size must be more than zero.';
  if (!Number.isFinite(input.cost) || input.cost < 0) return "Bottle cost can't be negative.";
  if (input.cost > 100000) return 'That bottle cost looks too high.';
  return null;
}

/** Cleans up what was typed before it's saved: trims text, rounds cost to cents. */
export function normalizePriceItem(input: PriceItemInput): PriceItemInput {
  return {
    ...input,
    name: input.name.trim(),
    type: input.type.trim(),
    cost: Math.round(input.cost * 100) / 100,
  };
}

const COLUMNS = 'id, name, category, type, size_ml, cost';

export async function listPriceItems(db: SupabaseClient): Promise<PriceItem[]> {
  const { data, error } = await db.from('price_items').select(COLUMNS).order('type').order('name');
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ ...row, size_ml: Number(row.size_ml), cost: Number(row.cost) })) as PriceItem[];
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
  if (error) throw new Error(error.message);
  return { ...data, size_ml: Number(data.size_ml), cost: Number(data.cost) } as PriceItem;
}

export async function deletePriceItem(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('price_items').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
