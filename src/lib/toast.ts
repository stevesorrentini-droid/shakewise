/**
 * Connect Toast: the parts that don't touch the network. Checking what a manager pastes from Toast
 * Web (Integrations > Toast API access > Manage credentials), the business days a sales pull
 * covers, and totalling the items sold in Toast orders into a report the sales reader matches to
 * the bar's drinks, like an uploaded product mix report.
 */

/** Toast's own API hosts only (e.g. https://ws-api.toasttab.com), so a pasted URL can't send the secret elsewhere. */
export function cleanToastHost(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.toasttab\.com$/.test(host)) return null;
  return `https://${host}`;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isGuid(s: string): boolean {
  return GUID.test(s.trim());
}

/** The longest stretch one pull covers: a count period is usually a week to a month. */
export const MAX_PULL_DAYS = 62;

/** Each business day from `from` to `to` (yyyy-mm-dd, both included) as Toast's yyyymmdd. Empty if out of order or too long. */
export function businessDays(from: string, to: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return [];
  const start = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const end = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return [];
  const days: string[] = [];
  for (let t = start; t <= end; t += 86_400_000) {
    if (days.length >= MAX_PULL_DAYS) return [];
    days.push(new Date(t).toISOString().slice(0, 10).replace(/-/g, ''));
  }
  return days;
}

/** The parts of a Toast Order object a sales total needs. */
interface ToastSelection {
  displayName?: string | null;
  quantity?: number | null;
  voided?: boolean | null;
  modifiers?: ToastSelection[] | null;
}
interface ToastCheck {
  voided?: boolean | null;
  deleted?: boolean | null;
  selections?: ToastSelection[] | null;
}
export interface ToastOrder {
  voided?: boolean | null;
  deleted?: boolean | null;
  checks?: ToastCheck[] | null;
}

export interface ToastItemSold {
  name: string;
  sold: number;
}

/**
 * Items sold across orders: every selection on a check that wasn't voided or deleted, by its name
 * on the check. Modifiers count too (a bar that rings "Vodka Soda" with a choice of vodka sells the
 * vodka as a modifier), listed as "Name (modifier)" so the reviewer can tell them apart.
 */
export function tallyOrders(orders: ToastOrder[]): { items: ToastItemSold[]; orders: number } {
  const sold = new Map<string, number>();
  let counted = 0;
  const add = (name: string, n: number) => sold.set(name, (sold.get(name) ?? 0) + n);
  const walk = (sel: ToastSelection, parentQty: number, isModifier: boolean) => {
    if (sel.voided) return;
    const qty = (typeof sel.quantity === 'number' && sel.quantity > 0 ? sel.quantity : 1) * parentQty;
    const name = (sel.displayName ?? '').trim();
    if (name) add(isModifier ? `${name} (modifier)` : name, qty);
    for (const m of sel.modifiers ?? []) walk(m, qty, true);
  };
  for (const order of orders) {
    if (order.voided || order.deleted) continue;
    let any = false;
    for (const check of order.checks ?? []) {
      if (check.voided || check.deleted) continue;
      for (const sel of check.selections ?? []) {
        walk(sel, 1, false);
        any = true;
      }
    }
    if (any) counted += 1;
  }
  const items = [...sold.entries()]
    .map(([name, n]) => ({ name, sold: Math.round(n * 100) / 100 }))
    .filter((i) => i.sold > 0)
    .sort((a, b) => b.sold - a.sold || a.name.localeCompare(b.name));
  return { items, orders: counted };
}

/** The items as a plain product mix report, for the same reader an uploaded report goes through. */
export function salesReportText(items: ToastItemSold[], from: string, to: string): string {
  const quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [`Toast item sales, business dates ${from} to ${to}`, 'Item,Quantity sold', ...items.map((i) => `${quote(i.name)},${i.sold}`)].join('\n');
}
