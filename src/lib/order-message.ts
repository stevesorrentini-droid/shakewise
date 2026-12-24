/**
 * The order list as a plain-text message for a rep: grouped by category, one line per item with how
 * many to order. No prices or on-hand counts: those are the bar's business, not the vendor's.
 */
import { formatUnits, INVENTORY_CATEGORY_LABEL, type OrderLine } from './inventory';
import type { PriceCategory } from './price-list';

const ORDER: PriceCategory[] = ['spirit', 'wine', 'sake', 'beer'];

export function orderMessage(orders: OrderLine[], opts: { venue?: string; date?: Date } = {}): string {
  const day = (opts.date ?? new Date()).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const venue = opts.venue?.trim();
  const lines: string[] = [`Order${venue ? ` for ${venue}` : ''}, ${day}`];
  for (const category of ORDER) {
    const group = orders.filter((o) => o.category === category);
    if (!group.length) continue;
    lines.push('', INVENTORY_CATEGORY_LABEL[category]);
    for (const o of group) lines.push(`- ${o.name}: ${formatUnits(o.order, o.format)}`);
  }
  lines.push('', 'Thank you!');
  return lines.join('\n');
}

/** A mailto: link with the order in the body, for sending from a laptop's mail app. */
export function orderMailto(message: string, venue?: string): string {
  const subject = `Order${venue?.trim() ? ` for ${venue.trim()}` : ''}`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}
