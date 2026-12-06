/**
 * Deliveries: what scanned invoices brought in, so the next inventory count's "Received" fills
 * itself. Units are buy units, like counts: bottles, kegs, or cases. Inventory is Pro (billing on),
 * so the database only accepts deliveries from accounts that may count.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { friendlyDbError } from './price-list';

export interface Delivery {
  priceItemId: string;
  units: number;
  vendor: string;
  receivedAt: string;
}

/** Adds the units per bottle, rounded so 0.1 + 0.2 reads 0.3. */
export function receivedByItem(deliveries: Pick<Delivery, 'priceItemId' | 'units'>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of deliveries) {
    if (!(d.units > 0)) continue;
    out[d.priceItemId] = Math.round(((out[d.priceItemId] ?? 0) + d.units) * 10000) / 10000;
  }
  return out;
}

/** "6", "2.5": how a received amount is typed on the count sheet. */
export function unitsText(units: number): string {
  return String(Math.round(units * 10000) / 10000);
}

export async function recordDeliveries(db: SupabaseClient, deliveries: Omit<Delivery, 'receivedAt'>[], venueId: string): Promise<void> {
  const rows = deliveries
    .filter((d) => d.units > 0)
    .map((d) => ({ price_item_id: d.priceItemId, units: d.units, vendor: d.vendor.slice(0, 120), venue_id: venueId }));
  if (rows.length === 0) return;
  const { error } = await db.from('deliveries').insert(rows);
  if (error) throw new Error(friendlyDbError(error.message));
}

/** Everything delivered after a moment (the last count), oldest first. */
export async function listDeliveriesSince(db: SupabaseClient, sinceIso: string, venueId: string): Promise<Delivery[]> {
  const { data, error } = await db
    .from('deliveries')
    .select('price_item_id, units, vendor, received_at')
    .eq('venue_id', venueId)
    .gt('received_at', sinceIso)
    .order('received_at')
    .limit(5000);
  if (error) throw new Error(friendlyDbError(error.message));
  return (data ?? []).map((r: Record<string, unknown>) => ({
    priceItemId: String(r.price_item_id),
    units: Number(r.units) || 0,
    vendor: String(r.vendor ?? ''),
    receivedAt: String(r.received_at),
  }));
}
