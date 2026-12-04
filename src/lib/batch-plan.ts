/**
 * Batching a cocktail for service: scale one drink's spec to fill a container (or make a number of
 * drinks), with water added for dilution if the batch won't be stirred or shaken over ice.
 * Saved on the cocktail as `batchPlans`. Pure functions only.
 *
 * Not the same as a house-made recipe (lib/batches.ts), which is an ingredient with a yield.
 */
import { ozToMl } from './costing';
import { parseAmount } from './parse';
import { costOfRow } from './batches';
import type { IngredientRow } from './cocktails';

/** A dash of bitters is about 1/32 oz. */
export const DASH_ML = ozToMl(1 / 32);
export const ML_PER_GALLON = 3785.41;
export const ML_PER_QUART = 946.353;

export const MAX_DILUTION_PCT = 60;
export const MAX_PLANS = 10;
const MAX_CONTAINER_ML = 100 * ML_PER_GALLON;
const MAX_DRINKS = 5000;

export interface BatchPlan {
  id: string;
  /** Fill a container, or make a number of drinks (an event). */
  target: 'container' | 'drinks';
  containerMl: number;
  drinks: number;
  /** Water added, as a % of the drink before dilution. 0 = stirred or shaken over ice at service. */
  dilutionPct: number;
  /** Ingredient row ids added per drink at service instead of going in the batch. */
  leaveOut: string[];
}

export const CONTAINERS: { label: string; ml: number }[] = [
  { label: '750 ml bottle', ml: 750 },
  { label: '1 L bottle', ml: 1000 },
  { label: '1.75 L bottle', ml: 1750 },
  { label: '½ gallon', ml: ML_PER_GALLON / 2 },
  { label: '1 gallon', ml: ML_PER_GALLON },
];

export const DILUTIONS: { label: string; pct: number; hint: string }[] = [
  { label: 'None', pct: 0, hint: 'Stirred or shaken over ice when served' },
  { label: 'Stirred 20%', pct: 20, hint: 'Poured straight from the batch, spirit-forward' },
  { label: 'Shaken 25%', pct: 25, hint: 'Poured straight from the batch, with citrus' },
];

export function newPlan(id: string, leaveOut: string[]): BatchPlan {
  return { id, target: 'container', containerMl: 1000, drinks: 20, dilutionPct: 0, leaveOut };
}

const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fallback;

/** Never trusts what's stored: bad fields fall back to defaults, lists are capped. */
export function cleanPlans(raw: unknown): BatchPlan[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === 'object' && typeof (p as { id?: unknown }).id === 'string')
    .slice(0, MAX_PLANS)
    .map((p) => ({
      id: (p.id as string).slice(0, 40),
      target: p.target === 'drinks' ? 'drinks' : 'container',
      containerMl: num(p.containerMl, 1, MAX_CONTAINER_ML, 1000),
      drinks: Math.round(num(p.drinks, 1, MAX_DRINKS, 20)),
      dilutionPct: num(p.dilutionPct, 0, MAX_DILUTION_PCT, 0),
      leaveOut: Array.isArray(p.leaveOut) ? p.leaveOut.filter((x): x is string => typeof x === 'string').slice(0, 60) : [],
    }));
}

/** One drink's amount of a row in ml (oz, ml, dashes), or null for things counted, not poured ("each"). */
export function rowMl(r: Pick<IngredientRow, 'quantity' | 'unit'>): number | null {
  const qty = parseAmount(r.quantity);
  if (r.unit === 'each') return null;
  if (qty === null || qty <= 0) return 0;
  if (r.unit === 'oz') return ozToMl(qty);
  if (r.unit === 'dash') return qty * DASH_ML;
  return qty;
}

/** Fresh juice, egg, dairy and anything fizzy don't keep in a batch: they're added when the drink is made. */
const AT_SERVICE = /\b(juice|lime|lemon|grapefruit|orange juice|egg|aquafaba|cream|milk|soda|tonic|sparkling|prosecco|champagne|cava|ginger beer|cola)\b/i;

export function defaultLeaveOut(rows: IngredientRow[]): string[] {
  return rows.filter((r) => rowMl(r) === null || AT_SERVICE.test(r.name)).map((r) => r.id);
}

/** Why a row starts outside the batch, for the screen. */
export function leaveOutReason(r: IngredientRow): string | null {
  if (rowMl(r) === null) return 'Garnish or counted item';
  return AT_SERVICE.test(r.name) ? "Fresh or fizzy: won't keep" : null;
}

/** The purchase size of a row in ml, when it's bought by volume. */
function buySizeMl(r: IngredientRow): number | null {
  const size = parseAmount(r.size);
  if (size === null || size <= 0) return null;
  if (r.buyUnit === 'ml') return size;
  if (r.buyUnit === 'L') return size * 1000;
  if (r.buyUnit === 'oz') return ozToMl(size);
  return null;
}

export interface BatchLine {
  rowId: string;
  name: string;
  /** One drink's amount as the spec says it ("2 oz", "2 dash"). */
  perDrink: string;
  /** One drink's amount, ml. */
  perDrinkMl: number;
  /** How much goes in the batch, ml. */
  batchMl: number;
  /** How many of the bottle you buy it in that is (1.6 = one and a bit), when it's bought by volume. */
  bottles: number | null;
  bottleMl: number | null;
  /** The size it's bought in, as typed ("750 ml", "32 oz"). */
  bottleLabel: string | null;
  cost: number | null;
}

export interface AtService {
  rowId: string;
  name: string;
  quantity: string;
  unit: IngredientRow['unit'];
  reason: string;
}

export interface BatchResult {
  lines: BatchLine[];
  waterMl: number;
  /** Everything in the container, ml. */
  totalMl: number;
  /** How many drinks the batch makes (not rounded: 23.4 is 23 drinks and a bit). */
  drinks: number;
  /** What to pour per drink from the batch, ml (diluted, without the at-service items). */
  pourMl: number;
  atService: AtService[];
  /** The batch's ingredients, or null when one has no price yet. */
  batchCost: number | null;
  /** Nothing to batch: every ingredient is left out or has no amount. */
  empty: boolean;
}

/**
 * The batch: every ingredient scaled up, plus water. `rows` should already carry current prices
 * (linkedRow), so the cost follows the price list.
 */
export function planBatch(rows: IngredientRow[], plan: BatchPlan): BatchResult {
  const out = new Set(plan.leaveOut);
  const inBatch = rows.filter((r) => !out.has(r.id) && rowMl(r) !== null && r.name.trim() !== '' && (rowMl(r) as number) > 0);
  const atService: AtService[] = rows
    .filter((r) => r.name.trim() !== '' && (out.has(r.id) || rowMl(r) === null))
    .map((r) => ({ rowId: r.id, name: r.name.trim(), quantity: r.quantity, unit: r.unit, reason: leaveOutReason(r) ?? 'Added at service' }));

  const perDrinkMl = inBatch.reduce((s, r) => s + (rowMl(r) as number), 0);
  const dilution = Math.min(Math.max(plan.dilutionPct, 0), MAX_DILUTION_PCT) / 100;
  const pourMl = perDrinkMl * (1 + dilution);
  if (perDrinkMl <= 0) {
    return { lines: [], waterMl: 0, totalMl: 0, drinks: 0, pourMl: 0, atService, batchCost: null, empty: true };
  }
  const drinks = plan.target === 'drinks' ? plan.drinks : plan.containerMl / pourMl;
  const lines: BatchLine[] = inBatch.map((r) => {
    const perDrink = rowMl(r) as number;
    const bottleMl = buySizeMl(r);
    const each = costOfRow(r);
    return {
      rowId: r.id,
      name: r.name.trim(),
      perDrink: `${r.quantity.trim()} ${r.unit}`,
      perDrinkMl: perDrink,
      batchMl: perDrink * drinks,
      bottles: bottleMl ? (perDrink * drinks) / bottleMl : null,
      bottleMl,
      bottleLabel: bottleMl ? `${r.size.trim()} ${r.buyUnit}` : null,
      cost: each === null ? null : each * drinks,
    };
  });
  const waterMl = perDrinkMl * dilution * drinks;
  const costs = lines.map((l) => l.cost);
  return {
    lines,
    waterMl,
    totalMl: pourMl * drinks,
    drinks,
    pourMl,
    atService,
    batchCost: costs.every((c) => c !== null) ? costs.reduce((a, b) => a + (b as number), 0) : null,
    empty: false,
  };
}

/** "1,183 ml" under a litre or two; "4.2 L" above. */
export function formatMl(ml: number): string {
  if (ml >= 2000) return `${(ml / 1000).toFixed(ml >= 10000 ? 1 : 2).replace(/\.?0+$/, '')} L`;
  return `${Math.round(ml).toLocaleString('en-US')} ml`;
}

/** Ounces to the nearest quarter, the way a jigger measures. */
export function formatOz(ml: number): string {
  const oz = Math.round((ml / ozToMl(1)) * 4) / 4;
  return `${oz.toLocaleString('en-US', { maximumFractionDigits: 2 })} oz`;
}

/** How much of the bought bottle a batch uses: "96% of a 750 ml", "2.4 × 1 L". */
export function bottlesText(bottles: number, label: string): string {
  return bottles < 0.995 ? `${Math.max(1, Math.round(bottles * 100))}% of a ${label}` : `${bottles.toFixed(1)} × ${label}`;
}

/** The container in words: "1 L bottle", or the amount for a size typed in. */
export function containerLabel(ml: number): string {
  const known = CONTAINERS.find((c) => Math.abs(c.ml - ml) < 0.5);
  return known ? known.label : formatMl(ml);
}

/** A short line for the list of saved batches: "1 L bottle · 20% water". */
export function planSummary(plan: BatchPlan): string {
  const size = plan.target === 'drinks' ? `${plan.drinks} drinks` : containerLabel(plan.containerMl);
  return `${size} · ${plan.dilutionPct > 0 ? `${plan.dilutionPct}% water` : 'no water'}`;
}
