/**
 * Sales go on the count that closes their period: a report for Nov 15 to Nov 30 belongs on the
 * Nov 30 count (the one after Nov 15). These find that count from the dates on a report, so a
 * report from any past period can be put where it belongs. Pure functions only.
 */
import type { InventoryCount, SaleLine } from './inventory';
import type { Drink } from './sales-report';

export interface SalesPeriod {
  /** The count that closes the period; its sales are the period's. */
  countId: string;
  /** The count before it, where the period starts. */
  from: string;
  to: string;
  /** Drinks already entered on it. */
  drinks: number;
}

/** Every period (count to count), newest first. `counts` in any order. */
export function salesPeriods(counts: InventoryCount[]): SalesPeriod[] {
  const byDate = [...counts].sort((a, b) => a.countedAt.localeCompare(b.countedAt));
  const out: SalesPeriod[] = [];
  for (let i = 1; i < byDate.length; i++) {
    out.push({ countId: byDate[i].id, from: byDate[i - 1].countedAt, to: byDate[i].countedAt, drinks: byDate[i].sales.length });
  }
  return out.reverse();
}

/** Whole days from a count (its local day) to a yyyy-mm-dd date. */
function daysApart(countIso: string, day: string): number {
  const c = new Date(countIso);
  const countDay = Date.UTC(c.getFullYear(), c.getMonth(), c.getDate());
  const [y, m, d] = day.split('-').map(Number);
  return Math.abs(Date.UTC(y, m - 1, d) - countDay) / 86_400_000;
}

/** How far a report's dates sit from a period (0 = lines up, a day either way allowed for). */
function distance(p: SalesPeriod, from: string, to: string): number {
  return Math.max(0, daysApart(p.from, from) - 1) + Math.max(0, daysApart(p.to, to) - 1);
}

/**
 * The period a report with these dates belongs to: the closest, if it's within a few days
 * (counts are often taken the morning after close). Null with no dates, or nothing close.
 */
export function periodForReport(periods: SalesPeriod[], from: string, to: string, slackDays = 3): SalesPeriod | null {
  if (!from || !to) return null;
  let best: SalesPeriod | null = null;
  let bestDistance = Infinity;
  for (const p of periods) {
    const d = distance(p, from, to);
    if (d < bestDistance) {
      best = p;
      bestDistance = d;
    }
  }
  return best && bestDistance <= slackDays ? best : null;
}

/** "Nov 15 to Nov 30" */
export function periodLabel(p: Pick<SalesPeriod, 'from' | 'to'>): string {
  const short = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${short(p.from)} to ${short(p.to)}`;
}

/** "Nov 15 to Nov 30" from a report's yyyy-mm-dd dates. */
export function reportLabel(from: string, to: string): string {
  const short = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  return from === to ? short(from) : `${short(from)} to ${short(to)}`;
}

/** Drinks sold, as a count's sales: named, whole numbers, nothing at zero. */
export function salesFromSold(sold: Record<string, number>, drinks: Drink[]): SaleLine[] {
  const names = new Map(drinks.map((d) => [d.key, d.name]));
  return Object.entries(sold)
    .filter(([key, n]) => names.has(key) && n > 0)
    .map(([key, n]) => ({ key, name: names.get(key) as string, sold: Math.floor(n) }));
}

/**
 * The business days whose sales belong to the period between two counts (yyyy-mm-dd, local).
 * A count before 3 pm is taken before that day's service (the morning after close), so that day's
 * sales come after it; a count later is taken after service, so its day's sales came before it.
 */
export function businessDaysBetween(fromIso: string, toIso: string): { from: string; to: string } {
  const local = (iso: string, shift: number) => {
    const d = new Date(iso);
    d.setDate(d.getDate() + shift);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const before3pm = (iso: string) => new Date(iso).getHours() < 15;
  const from = local(fromIso, before3pm(fromIso) ? 0 : 1);
  const to = local(toIso, before3pm(toIso) ? -1 : 0);
  return to < from ? { from, to: from } : { from, to };
}
