/**
 * The Waste log: bottles that left the bar without being sold (given to the kitchen, spilled,
 * broken, spoiled, comped). Amounts are buy units like counts: bottles, kegs or cases; a can from a
 * case is a fraction of the case. Waste logged between two counts is taken out of that count's
 * unaccounted gap. The table is waste_log (supabase/027).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PriceItem } from './price-list';
import { friendlyDbError } from './price-list';
import { countsLooseUnits } from './inventory';

export type WasteReason = 'kitchen' | 'spill' | 'broken' | 'spoiled' | 'comp' | 'other';

export const WASTE_REASONS: { key: WasteReason; label: string }[] = [
  { key: 'kitchen', label: 'To the kitchen' },
  { key: 'spill', label: 'Spilled' },
  { key: 'broken', label: 'Broken' },
  { key: 'spoiled', label: 'Spoiled' },
  { key: 'comp', label: 'Comped' },
  { key: 'other', label: 'Other' },
];

export const wasteReasonLabel = (r: WasteReason) => WASTE_REASONS.find((x) => x.key === r)?.label ?? 'Other';

export interface WasteEntry {
  id: string;
  itemId: string;
  /** The bottle's name now (from the price list). */
  name: string;
  /** Buy units: bottles, kegs or cases. */
  amount: number;
  /** Its cost per buy unit when logged. */
  unitCost: number;
  reason: WasteReason;
  note: string;
  /** When it happened. */
  loggedAt: string;
  createdAt: string;
  userId: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** What an entry cost: amount × its cost when logged. */
export const wasteValue = (w: Pick<WasteEntry, 'amount' | 'unitCost'>) => round2(w.amount * w.unitCost);

/** What's typed: loose cans for a case of beer, otherwise bottles or kegs. */
export function wasteInputUnit(item: Pick<PriceItem, 'format' | 'units_per_case'>): { word: string; plural: string; perBuyUnit: number } {
  if (countsLooseUnits({ format: item.format, unitsPerCase: item.units_per_case ?? null })) {
    return { word: 'can', plural: 'cans', perBuyUnit: item.units_per_case ?? 1 };
  }
  if (item.format === 'keg') return { word: 'keg', plural: 'kegs', perBuyUnit: 1 };
  return { word: 'bottle', plural: 'bottles', perBuyUnit: 1 };
}

/** "1.5 bottles", "3 cans": an entry's amount as it was typed. */
export function wasteAmountText(amount: number, item: Pick<PriceItem, 'format' | 'units_per_case'> | undefined): string {
  const unit = item ? wasteInputUnit(item) : { word: 'bottle', plural: 'bottles', perBuyUnit: 1 };
  const n = Math.round(amount * unit.perBuyUnit * 100) / 100;
  return `${n} ${n === 1 ? unit.word : unit.plural}`;
}

/** Waste per bottle (buy units) logged after one count up to and including the next. */
export function wasteBetween(entries: Pick<WasteEntry, 'itemId' | 'amount' | 'loggedAt'>[], fromIso: string, toIso: string): Map<string, number> {
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  const out = new Map<string, number>();
  for (const w of entries) {
    const at = new Date(w.loggedAt).getTime();
    if (!(at > from && at <= to)) continue;
    out.set(w.itemId, round4((out.get(w.itemId) ?? 0) + w.amount));
  }
  return out;
}

/** The entries in a count's period. */
export function entriesBetween<T extends Pick<WasteEntry, 'loggedAt'>>(entries: T[], fromIso: string, toIso: string): T[] {
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  return entries.filter((w) => {
    const at = new Date(w.loggedAt).getTime();
    return at > from && at <= to;
  });
}

/** $ per reason, biggest first. */
export function wasteByReason(entries: WasteEntry[]): { reason: WasteReason; value: number; count: number }[] {
  const map = new Map<WasteReason, { value: number; count: number }>();
  for (const w of entries) {
    const r = map.get(w.reason) ?? { value: 0, count: 0 };
    map.set(w.reason, { value: round2(r.value + wasteValue(w)), count: r.count + 1 });
  }
  return [...map.entries()].map(([reason, r]) => ({ reason, ...r })).sort((a, b) => b.value - a.value);
}

/**
 * When it happened, from the day picked: now for today, else midday that day (so a count taken that
 * evening comes after it).
 */
export function loggedAtFor(day: string, now: Date = new Date()): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return now.toISOString();
  const today = now.getFullYear() === y && now.getMonth() === m - 1 && now.getDate() === d;
  return today ? now.toISOString() : new Date(y, m - 1, d, 12).toISOString();
}

// ---------- Database ----------

export async function listWaste(db: SupabaseClient, venueId: string, items: Pick<PriceItem, 'id' | 'name'>[]): Promise<WasteEntry[]> {
  const { data, error } = await db
    .from('waste_log')
    .select('id, price_item_id, amount, unit_cost, reason, note, logged_at, created_at, user_id')
    .eq('venue_id', venueId)
    .order('logged_at', { ascending: false })
    .limit(5000);
  if (error) throw new Error(friendlyDbError(error.message));
  const names = new Map(items.map((i) => [i.id, i.name]));
  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    itemId: String(r.price_item_id),
    name: names.get(String(r.price_item_id)) ?? 'A bottle no longer on your list',
    amount: Number(r.amount) || 0,
    unitCost: Number(r.unit_cost) || 0,
    reason: (WASTE_REASONS.some((x) => x.key === r.reason) ? r.reason : 'other') as WasteReason,
    note: String(r.note ?? ''),
    loggedAt: String(r.logged_at),
    createdAt: String(r.created_at),
    userId: r.user_id ? String(r.user_id) : null,
  }));
}

export async function logWaste(
  db: SupabaseClient,
  venueId: string,
  entry: { itemId: string; amount: number; unitCost: number; reason: WasteReason; note: string; loggedAt: string },
): Promise<void> {
  const { error } = await db.from('waste_log').insert({
    venue_id: venueId,
    price_item_id: entry.itemId,
    amount: round4(entry.amount),
    unit_cost: Math.max(0, entry.unitCost),
    reason: entry.reason,
    note: entry.note.trim().slice(0, 200),
    logged_at: entry.loggedAt,
  });
  if (error) throw new Error(friendlyDbError(error.message));
}

export async function deleteWaste(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('waste_log').delete().eq('id', id);
  if (error) throw new Error(friendlyDbError(error.message));
}
