/**
 * Today: what needs the bar's attention this shift, from what's already in Shakewise. A count left
 * half done, bottles below par at the last count, prices that jumped on the last invoice, and a count
 * that's getting old. Each item says where to go to deal with it. Plain data so it's unit-tested.
 * (Searwise has the kitchen's version, with temps and prep.)
 */
import type { CountDraft } from '@/components/CountSheet';
import { formatMoney } from './costing';
import { orderList, type InventoryCount } from './inventory';
import type { PriceItem } from './price-list';
import type { UploadRecord } from './upload-history';

export type TodayTone = 'urgent' | 'todo' | 'info';
/** Where a line goes: the Inventory view, or a Costing tab. */
export type TodayPlace = 'inventory' | 'spirits' | 'wine' | 'sake' | 'beer' | 'cocktails' | 'batches' | 'menu';

export interface TodayItem {
  id: string;
  tone: TodayTone;
  title: string;
  detail: string;
  place: TodayPlace;
}

export interface TodayInput {
  now: Date;
  items: PriceItem[];
  /** Counting is on (Pro or the beta): count reminders make sense. */
  counting: boolean;
  lastCount: InventoryCount | null;
  draft: CountDraft | null;
  uploads: UploadRecord[];
}

const DAY = 24 * 60 * 60 * 1000;
/** A rise this big on an invoice is worth a look (as the invoice price alerts). */
const RISE = 0.03;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const listOf = (names: string[], max = 3) => (names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`);

/** Prices on the newest invoice (last 14 days) at least 3% above the previous invoice's price for the same bottle. */
export function priceJumps(uploads: UploadRecord[], now: Date): { name: string; was: number; now: number }[] {
  const invoices = uploads.filter((u) => u.kind === 'invoice').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = invoices[0];
  if (!latest || now.getTime() - Date.parse(latest.createdAt) > 14 * DAY) return [];
  const key = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ');
  const out: { name: string; was: number; now: number }[] = [];
  for (const line of latest.lines) {
    if (line.price === null || line.price <= 0) continue;
    const before = invoices
      .slice(1)
      .flatMap((u) => u.lines)
      .find((l) => key(l.name) === key(line.name) && l.price !== null && l.price > 0);
    if (before && line.price >= before.price! * (1 + RISE)) out.push({ name: line.name, was: before.price!, now: line.price });
  }
  return out.sort((a, b) => b.now / b.was - a.now / a.was);
}

export function todayItems(input: TodayInput): TodayItem[] {
  const { now } = input;
  const items: TodayItem[] = [];

  const counted = input.draft ? Object.keys(input.draft.entries).length : 0;
  if (input.counting && input.draft && counted > 0 && !input.draft.editingId) {
    items.push({
      id: 'draft',
      tone: 'urgent',
      title: `A count is half done: ${counted} item${counted === 1 ? '' : 's'} counted`,
      detail: `Started for ${shortDate(`${input.draft.date}T12:00:00`)}. Finish it and save so it counts.`,
      place: 'inventory',
    });
  }

  if (input.counting && input.lastCount) {
    const order = orderList(input.lastCount.lines, new Map(input.items.map((i) => [i.id, i.par ?? null])));
    if (order.length) {
      const cost = order.reduce((s, o) => s + o.order * o.cost, 0);
      items.push({
        id: 'order',
        tone: 'todo',
        title: `${order.length} below par: ${listOf(order.map((o) => o.name))}`,
        detail: `At the ${shortDate(input.lastCount.countedAt)} count, about ${formatMoney(cost)} to order. Open the count to send the order.`,
        place: 'inventory',
      });
    }
  }

  const jumps = priceJumps(input.uploads, now);
  if (jumps.length) {
    const top = jumps[0];
    items.push({
      id: 'prices',
      tone: 'info',
      title: `Price up on the last invoice: ${listOf(jumps.map((j) => j.name))}`,
      detail: `${top.name} ${formatMoney(top.was)} → ${formatMoney(top.now)} (+${Math.round((top.now / top.was - 1) * 100)}%). Check your drinks on Menu check-up.`,
      place: 'menu',
    });
  }

  if (input.counting) {
    const age = input.lastCount ? Math.floor((now.getTime() - Date.parse(input.lastCount.countedAt)) / DAY) : null;
    if (age === null && !input.draft) items.push({ id: 'count', tone: 'info', title: 'No inventory count yet', detail: 'Count the bar to get an order list and your pour cost.', place: 'inventory' });
    else if (age !== null && age >= 7) items.push({ id: 'count', tone: 'info', title: `Last count was ${age} days ago`, detail: 'A weekly count keeps the order list and pour cost honest.', place: 'inventory' });
  }

  const rank: Record<TodayTone, number> = { urgent: 0, todo: 1, info: 2 };
  return items.sort((a, b) => rank[a.tone] - rank[b.tone]);
}
