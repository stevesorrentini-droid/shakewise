/**
 * The Pass: after signing in, every venue on one screen, each with a glance at what was last
 * worked on there. Like the pass in a kitchen, where everything is checked before it goes out.
 * Pure functions only; the screen is src/components/ThePass.tsx.
 */
import { batchCosts, isBatch, linkedRow } from './batches';
import { planBatch, planSummary } from './batch-plan';
import type { SavedCocktail } from './cocktails';
import { countValue, usageBetween, type InventoryCount } from './inventory';
import { cocktailLine } from './menu-check';
import { parseAmount } from './parse';
import type { PriceItem } from './price-list';

/** Everything one venue has, for its glance. */
export interface VenueData {
  items: PriceItem[];
  /** Newest edit first. */
  cocktails: SavedCocktail[];
  /** Newest count first. */
  counts: InventoryCount[];
}

export type CostGlance =
  /** What went out of the bottles between the last two counts ÷ what those drinks sold for. */
  | { kind: 'pct'; pct: number; used: number; sales: number; from: string; to: string }
  /** Two counts but no sales yet: the $ that went out. */
  | { kind: 'used'; used: number; from: string; to: string }
  /** Two counts with nothing used between them (often both on one day): what's on the shelf, and count again. */
  | { kind: 'nothing-used'; value: number; from: string; to: string }
  /** One count: what's on the shelf. */
  | { kind: 'shelf'; value: number; at: string }
  | { kind: 'none' };

export type Glance =
  | { kind: 'cost'; cost: CostGlance }
  | { kind: 'cocktail'; name: string; cost: number | null; pct: number | null; target: number }
  | { kind: 'batch'; name: string; summary: string; drinks: number }
  | { kind: 'empty' };

/** Where each last_view counts as: costing tabs and Inventory are about cost. */
export function areaOf(view: string | null): 'cost' | 'cocktails' | 'batches' | null {
  if (!view) return null;
  if (view === 'cocktails' || view === 'batches') return view;
  return 'cost';
}

const AREA_LABEL: Record<string, string> = {
  spirits: 'Spirits',
  wine: 'Wine',
  sake: 'Sake',
  beer: 'Beer',
  cocktails: 'Cocktails',
  batches: 'Batches',
  menu: 'Menu check-up',
  inventory: 'Inventory',
};

export function viewLabel(view: string | null): string | null {
  return view ? (AREA_LABEL[view] ?? null) : null;
}

/** What a drink sold for: a cocktail's sell price, or a bottle's menu price. Null when not set. */
function priceOf(key: string, cocktails: Map<string, SavedCocktail>, items: Map<string, PriceItem>): number | null {
  const [kind, id] = key.split(':');
  if (kind === 'cocktail') return parseAmount(cocktails.get(id)?.sellPrice ?? '');
  if (kind === 'item') return items.get(id)?.menu_price ?? null;
  return null;
}

/** Beverage cost from the last two counts and the sales between them. */
export function costGlance(data: VenueData): CostGlance {
  const [latest, previous] = data.counts;
  if (!latest) return { kind: 'none' };
  if (!previous) return { kind: 'shelf', value: countValue(latest.lines).total, at: latest.countedAt };
  const used = Math.max(0, usageBetween(previous, latest).reduce((s, u) => s + u.used * u.cost, 0));
  const cocktails = new Map(data.cocktails.map((c) => [c.id, c]));
  const items = new Map(data.items.map((i) => [i.id, i]));
  const sales = latest.sales.reduce((s, l) => s + Math.max(0, l.sold) * (priceOf(l.key, cocktails, items) ?? 0), 0);
  const span = { from: previous.countedAt, to: latest.countedAt };
  // $0.00 used (or 0% cost) tells nobody anything: show the shelf, and when to count again.
  if (used < 0.005) return { kind: 'nothing-used', value: countValue(latest.lines).total, ...span };
  return sales > 0 ? { kind: 'pct', pct: used / sales, used, sales, ...span } : { kind: 'used', used, ...span };
}

/**
 * The glance: what was open last. Cocktails shows the newest cocktail's cost; Batches the newest
 * batch; anything else (costing, Menu check-up, Inventory) the beverage cost. With nothing open
 * yet it shows whatever the venue has, and an empty venue says so.
 */
export function glanceFor(data: VenueData, lastView: string | null): Glance {
  const drinks = data.cocktails.filter((c) => !isBatch(c));
  const area = areaOf(lastView);
  const cocktail = drinks[0];
  const batched = drinks.find((c) => c.batchPlans?.length);

  if (area === 'batches' && batched) {
    const plan = batched.batchPlans![0];
    const byId = new Map(data.items.map((i) => [i.id, i]));
    const houseMade = batchCosts(data.cocktails, byId);
    const result = planBatch(batched.rows.map((r) => linkedRow(r, byId, houseMade)), plan);
    return { kind: 'batch', name: batched.name.trim() || 'Untitled', summary: planSummary(plan), drinks: result.drinks };
  }
  if ((area === 'cocktails' || (area === null && data.counts.length === 0)) && cocktail) {
    const byId = new Map(data.items.map((i) => [i.id, i]));
    const line = cocktailLine(cocktail, byId, batchCosts(data.cocktails, byId));
    return { kind: 'cocktail', name: line.name, cost: line.cost, pct: line.pct, target: line.target };
  }
  if (data.counts.length || data.items.length || area === 'cost') return { kind: 'cost', cost: costGlance(data) };
  return { kind: 'empty' };
}

/** "today", "yesterday", "3 days ago", or a date. */
export function whenText(iso: string | null, now: Date = new Date()): string | null {
  if (!iso) return null;
  const then = new Date(iso);
  const day = (d: Date) => Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);
  const days = day(now) - day(then);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Groups each person's rows by venue. */
export function byVenue<T extends { venue_id?: unknown }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const id = String(r.venue_id ?? '');
    out.set(id, [...(out.get(id) ?? []), r]);
  }
  return out;
}
