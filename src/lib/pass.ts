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
export function priceOf(key: string, cocktails: Map<string, SavedCocktail>, items: Map<string, PriceItem>): number | null {
  const [kind, id] = key.split(':');
  if (kind === 'cocktail') return parseAmount(cocktails.get(id)?.sellPrice ?? '');
  if (kind === 'item') return items.get(id)?.menu_price ?? null;
  return null;
}

/** Beverage cost from the last two counts and the sales between them. */
export function costGlance(data: VenueData): CostGlance {
  const [latest, previous] = data.counts;
  if (!latest) return { kind: 'none' };
  if (!previous) return { kind: 'shelf', value: countValue(latest.lines, latest.batches).total, at: latest.countedAt };
  const used = Math.max(0, usageBetween(previous, latest).reduce((s, u) => s + u.used * u.cost, 0));
  const cocktails = new Map(data.cocktails.map((c) => [c.id, c]));
  const items = new Map(data.items.map((i) => [i.id, i]));
  const sales = latest.sales.reduce((s, l) => s + Math.max(0, l.sold) * (priceOf(l.key, cocktails, items) ?? 0), 0);
  const span = { from: previous.countedAt, to: latest.countedAt };
  // $0.00 used (or 0% cost) tells nobody anything: show the shelf, and when to count again.
  if (used < 0.005) return { kind: 'nothing-used', value: countValue(latest.lines, latest.batches).total, ...span };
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

/**
 * One venue's kitchen in Searwise, the sister app (same account, same venues). Counts only: a
 * plate's food cost needs Searwise's own costing, so its menu check-up stays over there.
 */
export interface KitchenData {
  ingredients: number;
  dishes: number;
  subs: number;
  /** Newest count first. Each line: full packs + loose amount in the pack's unit, at that day's price. */
  counts: { countedAt: string; lines: { full?: unknown; loose?: unknown; packSize?: unknown; price?: unknown }[] }[];
}

export interface KitchenGlance {
  ingredients: number;
  dishes: number;
  subs: number;
  lastCount: { at: string; value: number } | null;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** What's on the shelf on a Searwise count: (full + loose ÷ pack size) × price per pack. */
export function kitchenCountValue(lines: KitchenData['counts'][number]['lines']): number {
  return lines.reduce((s, l) => {
    const pack = num(l.packSize);
    const packs = num(l.full) + (pack > 0 ? num(l.loose) / pack : 0);
    return s + packs * num(l.price);
  }, 0);
}

/** The venue's kitchen at a glance, or null when it has no kitchen in Searwise yet. */
export function kitchenGlance(k: KitchenData | undefined): KitchenGlance | null {
  if (!k || (k.ingredients === 0 && k.dishes === 0 && k.subs === 0 && k.counts.length === 0)) return null;
  const latest = k.counts[0];
  return {
    ingredients: k.ingredients,
    dishes: k.dishes,
    subs: k.subs,
    lastCount: latest ? { at: latest.countedAt, value: kitchenCountValue(latest.lines) } : null,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "12 dishes · 3 sub-recipes", or "8 ingredients priced" before any dish is saved. */
export function kitchenSummary(g: KitchenGlance): string {
  const parts: string[] = [];
  if (g.dishes) parts.push(plural(g.dishes, 'dish', 'dishes'));
  if (g.subs) parts.push(plural(g.subs, 'sub-recipe'));
  if (!parts.length) parts.push(`${plural(g.ingredients, 'ingredient')} priced`);
  return parts.join(' · ');
}

/** Groups Searwise rows by venue into each venue's kitchen. */
export function kitchensByVenue(
  ingredients: { venue_id?: unknown }[],
  dishes: { venue_id?: unknown; kind?: unknown }[],
  counts: { venue_id?: unknown; counted_at?: unknown; lines?: unknown }[],
): Map<string, KitchenData> {
  const out = new Map<string, KitchenData>();
  const get = (id: unknown) => {
    const key = String(id ?? '');
    if (!out.has(key)) out.set(key, { ingredients: 0, dishes: 0, subs: 0, counts: [] });
    return out.get(key)!;
  };
  for (const r of ingredients) get(r.venue_id).ingredients++;
  for (const r of dishes) get(r.venue_id)[r.kind === 'sub' ? 'subs' : 'dishes']++;
  for (const r of counts) {
    get(r.venue_id).counts.push({ countedAt: String(r.counted_at ?? ''), lines: Array.isArray(r.lines) ? r.lines : [] });
  }
  for (const k of out.values()) k.counts.sort((a, b) => Date.parse(b.countedAt) - Date.parse(a.countedAt));
  return out;
}
