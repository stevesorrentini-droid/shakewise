import type { SupabaseClient } from '@supabase/supabase-js';
import type { CountLine, InventoryCount, SaleLine } from './inventory';
import { friendlyDbError } from './price-list';
import { cleanBatchLine } from './batch-count';
import type { BatchCountLine } from './inventory';

/** Said when the database refuses a count because the account isn't on Pro (once billing is on). */
export const NEEDS_PRO_MESSAGE = 'Inventory is part of Shakewise Pro. Upgrade to save counts.';

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

/** Keeps only what a count line should hold, so old or odd rows never break the screen. */
function cleanLine(raw: Record<string, unknown>): CountLine | null {
  if (typeof raw?.itemId !== 'string' || typeof raw.name !== 'string') return null;
  return {
    itemId: raw.itemId,
    name: raw.name,
    category: (raw.category as CountLine['category']) ?? 'spirit',
    type: typeof raw.type === 'string' ? raw.type : '',
    format: (raw.format as CountLine['format']) ?? 'bottle',
    sizeMl: num(raw.sizeMl),
    unitsPerCase: raw.unitsPerCase == null ? null : num(raw.unitsPerCase),
    cost: num(raw.cost),
    full: num(raw.full),
    partial: num(raw.partial),
    received: num(raw.received),
  };
}

function cleanSale(raw: Record<string, unknown>): SaleLine | null {
  if (typeof raw?.key !== 'string') return null;
  return { key: raw.key, name: typeof raw.name === 'string' ? raw.name : '', sold: num(raw.sold) };
}

export function toCount(row: Record<string, unknown>): InventoryCount {
  const lines = Array.isArray(row.lines) ? row.lines : [];
  const sales = Array.isArray(row.sales) ? row.sales : [];
  const batches = Array.isArray(row.batches) ? row.batches.map(cleanBatchLine).filter((b): b is BatchCountLine => b !== null) : [];
  return {
    id: String(row.id),
    countedAt: String(row.counted_at),
    savedAt: row.created_at ? String(row.created_at) : undefined,
    note: String(row.note ?? ''),
    lines: lines.map(cleanLine).filter((l): l is CountLine => l !== null),
    sales: sales.map(cleanSale).filter((s): s is SaleLine => s !== null),
    batches,
    ...(row.user_id ? { userId: String(row.user_id) } : {}),
  };
}

function dbError(message: string, code?: string): Error {
  // 42501: row-level security refused the write. For counts, that means Pro is required.
  if (code === '42501' || /row-level security/i.test(message)) return new Error(NEEDS_PRO_MESSAGE);
  return new Error(friendlyDbError(message));
}

/** The latest counts first. */
export async function listCounts(db: SupabaseClient, venueId: string, limit = 60): Promise<InventoryCount[]> {
  const { data, error } = await db
    .from('inventory_counts')
    .select('*')
    .eq('venue_id', venueId)
    .order('counted_at', { ascending: false })
    .limit(limit);
  if (error) throw dbError(error.message, error.code);
  return (data ?? []).map(toCount);
}

/** Adds a count (no id yet) or updates one. Returns it as saved. */
export async function saveCount(
  db: SupabaseClient,
  count: Omit<InventoryCount, 'id'> & { id?: string },
  venueId: string,
): Promise<InventoryCount> {
  // Only batches with something on hand are kept: a batch that isn't there counts as none either way.
  const batches = (count.batches ?? []).filter((b) => b.full > 0 || b.partial > 0);
  const fields = { counted_at: count.countedAt, note: count.note.slice(0, 500), lines: count.lines, sales: count.sales, batches };
  const query = count.id
    ? db.from('inventory_counts').update(fields).eq('id', count.id).select('*').single()
    : db.from('inventory_counts').insert({ ...fields, venue_id: venueId }).select('*').single();
  const { data, error } = await query;
  if (error) throw dbError(error.message, error.code);
  return toCount(data);
}

export async function deleteCount(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('inventory_counts').delete().eq('id', id);
  if (error) throw dbError(error.message, error.code);
}
