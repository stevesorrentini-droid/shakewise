/**
 * Orders go to more than one rep: Southern Glazer's for spirits, RNDC for wine, the beer distributor.
 * Each bottle goes to the vendor that last delivered it (from scanned invoices), so the order list
 * splits into one message per rep. Anything never delivered on a scanned invoice is left on its own.
 * (Same as Searwise.)
 */

const key = (vendor: string) => vendor.trim().replace(/\s+/g, ' ').toLowerCase();

/** Each item's latest vendor, by the most recent delivery that named one. */
export function lastVendors(deliveries: { priceItemId: string; vendor?: string; receivedAt: string }[]): Map<string, string> {
  const latest = new Map<string, { vendor: string; at: string }>();
  for (const d of deliveries) {
    const vendor = (d.vendor ?? '').trim().replace(/\s+/g, ' ');
    if (!vendor) continue;
    const seen = latest.get(d.priceItemId);
    if (!seen || d.receivedAt > seen.at) latest.set(d.priceItemId, { vendor, at: d.receivedAt });
  }
  return new Map([...latest].map(([id, v]) => [id, v.vendor]));
}

export interface VendorOrder<T> {
  /** Null: no scanned invoice has brought it in yet. */
  vendor: string | null;
  orders: T[];
}

/** The order list split by vendor, A to Z (spellings that differ only in case or spaces are one vendor), unknown last. */
export function ordersByVendor<T extends { itemId: string }>(orders: T[], vendors: Map<string, string>): VendorOrder<T>[] {
  const groups = new Map<string, VendorOrder<T>>();
  const none: T[] = [];
  for (const o of orders) {
    const vendor = vendors.get(o.itemId);
    if (!vendor) {
      none.push(o);
      continue;
    }
    const k = key(vendor);
    const group = groups.get(k) ?? { vendor, orders: [] };
    group.orders.push(o);
    groups.set(k, group);
  }
  const out = [...groups.values()].sort((a, b) => a.vendor!.localeCompare(b.vendor!));
  if (none.length) out.push({ vendor: null, orders: none });
  return out;
}
