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

/**
 * When an invoice's bottles count as received: midday on the date printed on it (so a count taken
 * that evening includes them), or now when it has no date. yyyy-mm-dd in.
 */
export function receivedAtFor(invoiceDay: string, now: Date = new Date()): string {
  const [y, m, d] = invoiceDay.split('-').map(Number);
  if (!y || !m || !d) return now.toISOString();
  const at = new Date(y, m - 1, d, 12);
  return at > now ? now.toISOString() : at.toISOString();
}

export async function recordDeliveries(
  db: SupabaseClient,
  deliveries: Omit<Delivery, 'receivedAt'>[],
  venueId: string,
  /** The invoice's date as a moment (receivedAtFor), and its id on Invoices & sales, so a date fixed there moves them too. */
  opts: { receivedAt?: string; uploadId?: string } = {},
): Promise<void> {
  const rows = deliveries
    .filter((d) => d.units > 0)
    .map((d) => ({
      price_item_id: d.priceItemId,
      units: d.units,
      vendor: d.vendor.slice(0, 120),
      venue_id: venueId,
      ...(opts.receivedAt ? { received_at: opts.receivedAt } : {}),
      ...(opts.uploadId ? { upload_id: opts.uploadId } : {}),
    }));
  if (rows.length === 0) return;
  const { error } = await db.from('deliveries').insert(rows);
  if (error) throw new Error(friendlyDbError(error.message));
}

/**
 * What was received between two counts by the invoices' dates: after `fromIso` (the count before;
 * null for none) up to and including `toIso` (this count), oldest first.
 */
export async function listDeliveriesBetween(db: SupabaseClient, venueId: string, fromIso: string | null, toIso: string): Promise<Delivery[]> {
  let q = db.from('deliveries').select('price_item_id, units, vendor, received_at').eq('venue_id', venueId).lte('received_at', toIso);
  if (fromIso) q = q.gt('received_at', fromIso);
  const { data, error } = await q.order('received_at').limit(5000);
  if (error) throw new Error(friendlyDbError(error.message));
  return (data ?? []).map((r: Record<string, unknown>) => ({
    priceItemId: String(r.price_item_id),
    units: Number(r.units) || 0,
    vendor: String(r.vendor ?? ''),
    receivedAt: String(r.received_at),
  }));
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

/**
 * Received from invoices, merged into a count's entries: amounts filled in from invoices before are
 * replaced (or cleared), amounts typed by hand are kept, bottles new to the invoices are added.
 */
export function withInvoiced<E extends { full: string; partial: number; received: string; invoiced?: number }>(
  entries: Record<string, E>,
  received: Record<string, number>,
): Record<string, E> {
  const out: Record<string, E> = {};
  for (const [id, e] of Object.entries(entries)) {
    if (e.invoiced === undefined) {
      out[id] = e;
      continue;
    }
    const units = received[id];
    const { invoiced: _was, ...rest } = e;
    void _was;
    const next = (units ? { ...rest, received: unitsText(units), invoiced: units } : { ...rest, received: '' }) as E;
    if (next.full || next.partial || next.received) out[id] = next;
  }
  for (const [id, units] of Object.entries(received)) {
    if (!out[id]) out[id] = { full: '', partial: 0, received: unitsText(units), invoiced: units } as E;
    else if (out[id].invoiced === undefined && !out[id].received) out[id] = { ...out[id], received: unitsText(units), invoiced: units };
  }
  return out;
}
