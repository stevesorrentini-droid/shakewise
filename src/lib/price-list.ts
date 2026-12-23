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
  /** What you charge for one pour (or one can/bottle of beer). Used by Menu check-up. */
  menu_price?: number | null;
  /** Pour size in oz when it isn't the usual one for the category. */
  pour_oz?: number | null;
  /** Inventory: how many to keep on hand (bottles, kegs or cases). Below it, the order list says how many to buy. */
  par?: number | null;
  /** N/A beer, wine or spirits: listed on Menu check-up's N/A list instead of the wine or beer list. */
  non_alcoholic?: boolean;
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
  if (input.menu_price != null) {
    if (!Number.isFinite(input.menu_price) || input.menu_price < 0) return "Menu price can't be negative.";
    if (input.menu_price > 100000) return 'That menu price looks too high.';
  }
  if (input.pour_oz != null) {
    if (!Number.isFinite(input.pour_oz) || input.pour_oz <= 0) return 'Pour must be more than zero.';
    if (input.pour_oz > 64) return 'That pour looks too big (64 oz max).';
  }
  if (input.par != null) {
    if (!Number.isFinite(input.par) || input.par < 0) return "Par can't be negative.";
    if (input.par > 10000) return 'That par looks too high.';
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
    ...(input.menu_price != null ? { menu_price: Math.round(input.menu_price * 100) / 100 } : {}),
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

const numOrNull = (v: unknown) => (v == null ? null : Number(v));

/** Database row -> PriceItem (numbers come back as strings from numeric columns). */
export function toItem(row: Record<string, unknown>): PriceItem {
  return {
    id: String(row.id),
    name: String(row.name),
    category: row.category as PriceCategory,
    type: String(row.type ?? ''),
    format: (row.format as PriceFormat | undefined) ?? 'bottle',
    size_ml: Number(row.size_ml),
    cost: Number(row.cost),
    units_per_case: numOrNull(row.units_per_case),
    // Left out (not null) when the database doesn't have these columns yet, so saving never sends them.
    ...('menu_price' in row ? { menu_price: numOrNull(row.menu_price) } : {}),
    ...('pour_oz' in row ? { pour_oz: numOrNull(row.pour_oz) } : {}),
    ...('par' in row ? { par: numOrNull(row.par) } : {}),
    ...('non_alcoholic' in row ? { non_alcoholic: row.non_alcoholic === true } : {}),
  };
}

// '*' keeps reading working even when a newer column hasn't been added to the database yet.
const COLUMNS = '*';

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

/** One venue's bottles. */
export async function listPriceItems(db: SupabaseClient, venueId: string): Promise<PriceItem[]> {
  const { data, error } = await db.from('price_items').select(COLUMNS).eq('venue_id', venueId).order('type').order('name');
  if (error) throw new Error(friendlyDbError(error.message));
  return (data ?? []).map(toItem);
}

const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Another saved bottle that is the same thing: same name (ignoring case and extra spaces),
 * category, format and size. Saving it again would make two rows that look identical in every picker.
 */
export function findDuplicate(input: PriceItemInput, items: PriceItem[]): PriceItem | null {
  return (
    items.find(
      (i) =>
        i.id !== input.id &&
        i.category === input.category &&
        i.format === input.format &&
        Math.abs(i.size_ml - input.size_ml) < 1 &&
        sameName(i.name, input.name),
    ) ?? null
  );
}

export function duplicateMessage(existing: PriceItem): string {
  const size = existing.format === 'keg' ? 'keg' : `${Math.round(existing.size_ml)} ml`;
  return `${existing.name} (${size}) is already on your list. Pick it to update its price instead.`;
}

/** Adds a new bottle, or updates it when it already has an id. Returns the saved row. */
/** Saving changes to a bottle that was deleted on another device. */
export class RemovedElsewhereError extends Error {
  constructor(name: string) {
    super(`${name.trim()} was removed on another device, so your change wasn’t saved. Your list is up to date now.`);
    this.name = 'RemovedElsewhereError';
  }
}

export async function savePriceItem(db: SupabaseClient, input: PriceItemInput, venueId: string): Promise<PriceItem> {
  const problem = validatePriceItem(input);
  if (problem) throw new Error(problem);
  const { id, ...fields } = normalizePriceItem(input);
  const query = id
    ? db.from('price_items').update(fields).eq('id', id).select(COLUMNS).single()
    : db.from('price_items').insert({ ...fields, venue_id: venueId }).select(COLUMNS).single();
  const { data, error } = await query;
  // Updating a row that no longer exists returns no row ("PGRST116"): it was deleted on another device.
  if (error && id && error.code === 'PGRST116') throw new RemovedElsewhereError(input.name);
  if (error) throw new Error(friendlyDbError(error.message));
  return toItem(data);
}

/**
 * Adds bottles that already have ids (made before signing in), keeping those ids so cocktails
 * linked to them stay linked. A bottle already added (e.g. a retry) is skipped, not doubled.
 */
export async function insertPriceItemsWithIds(db: SupabaseClient, items: PriceItem[], venueId: string): Promise<PriceItem[]> {
  if (items.length === 0) return [];
  const rows = items.map((item) => {
    const problem = validatePriceItem(item);
    if (problem) throw new Error(`${item.name}: ${problem}`);
    return { ...normalizePriceItem(item), venue_id: venueId };
  });
  const { data, error } = await db
    .from('price_items')
    .upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
    .select(COLUMNS);
  if (error) throw new Error(friendlyDbError(error.message));
  return (data ?? []).map(toItem);
}

export async function deletePriceItem(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('price_items').delete().eq('id', id);
  if (error) throw new Error(friendlyDbError(error.message));
}
