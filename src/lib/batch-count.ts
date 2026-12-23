/**
 * Counting batches: the house-made recipes (syrups, infusions, cordials) and the cocktails batched
 * for service on the Batches tab, as lines on the count sheet. Each is counted like a bottle (whole
 * batches or containers, plus tenths of the open one), valued at what a batch costs to make, and
 * its bottles count as still on hand, so batching ahead doesn't look like liquor went missing.
 * Pure functions only.
 */
import type { SavedCocktail } from './cocktails';
import { batchCosts, isBatch, linkedRow, yieldMl } from './batches';
import { planBatch, planSummary } from './batch-plan';
import { buyUnitMl, rowMl, type BatchCountLine } from './inventory';
import { parseAmount } from './parse';
import type { PriceItem } from './price-list';
import type { VoiceItem } from './voice-count';

/** What's typed for one batch while counting, like a bottle's. */
export interface BatchEntry {
  full: string;
  partial: number;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;
const cents = (n: number) => Math.round(n * 100) / 100;

function formatYield(ml: number): string {
  if (ml >= 1000) return `${Math.round(ml / 10) / 100} L`;
  return `${Math.round(ml)} ml`;
}

function addPart(parts: Map<string, number>, itemId: string, units: number) {
  if (units > 0) parts.set(itemId, (parts.get(itemId) ?? 0) + units);
}

const toList = (parts: Map<string, number>) => [...parts].map(([itemId, units]) => ({ itemId, units: round4(units) }));

/**
 * Every batch that can be counted, blank (nothing on hand), in the order they're listed: house-made
 * recipes with a yield first, then each saved batch from the Batches tab. What one batch holds and
 * costs comes from the recipe and the price list today.
 */
export function countableBatches(cocktails: SavedCocktail[], items: PriceItem[]): BatchCountLine[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const costs = batchCosts(cocktails, byId);
  const recipes = new Map(cocktails.filter(isBatch).map((c) => [c.id, c]));

  /** Bottles in one batch of a house-made recipe, in buy units. */
  function recipeParts(id: string): Map<string, number> {
    const parts = new Map<string, number>();
    for (const r of recipes.get(id)?.rows ?? []) {
      const item = r.priceItemId ? byId.get(r.priceItemId) : undefined;
      if (item) addPart(parts, item.id, rowMl(r, item) / buyUnitMl(item));
    }
    return parts;
  }

  const out: BatchCountLine[] = [];
  for (const c of recipes.values()) {
    const made = yieldMl(c.batch);
    if (!made) continue;
    out.push({
      key: `recipe:${c.id}`,
      name: c.name.trim() || 'House-made',
      detail: `House-made · makes ${formatYield(made)}`,
      yieldMl: made,
      cost: cents(costs.get(c.id)?.cost ?? 0),
      full: 0,
      partial: 0,
      parts: toList(recipeParts(c.id)),
    });
  }

  for (const c of cocktails) {
    if (isBatch(c) || !c.batchPlans?.length) continue;
    const rows = c.rows.map((r) => linkedRow(r, byId, costs));
    for (const plan of c.batchPlans) {
      const result = planBatch(rows, plan);
      if (result.empty || result.totalMl <= 0) continue;
      const parts = new Map<string, number>();
      for (const line of result.lines) {
        const row = c.rows.find((r) => r.id === line.rowId);
        const item = row?.priceItemId ? byId.get(row.priceItemId) : undefined;
        if (item) addPart(parts, item.id, line.batchMl / buyUnitMl(item));
        // A house-made ingredient in the batch: its own bottles, in proportion.
        const made = row?.batchId ? yieldMl(recipes.get(row.batchId)?.batch) : null;
        if (row?.batchId && made) {
          for (const [id, units] of recipeParts(row.batchId)) addPart(parts, id, (units * line.batchMl) / made);
        }
      }
      out.push({
        key: `plan:${c.id}:${plan.id}`,
        name: `${c.name.trim() || 'Untitled cocktail'} batch`,
        detail: planSummary(plan),
        yieldMl: result.totalMl,
        cost: cents(result.batchCost ?? 0),
        full: 0,
        partial: 0,
        parts: toList(parts),
      });
    }
  }
  return out;
}

/** The batches for a count, from what's typed (a batch not typed in counts as none on hand). */
export function draftBatchLines(batches: BatchCountLine[], entries: Record<string, BatchEntry> = {}): BatchCountLine[] {
  return batches.map((b) => {
    const e = entries[b.key];
    return e ? { ...b, full: Math.max(0, Math.floor(parseAmount(e.full) ?? 0)), partial: Math.min(Math.max(0, e.partial || 0), 0.9) } : b;
  });
}

/** What a saved count's batches looked like on the sheet, for editing it. */
export function batchEntries(batches: BatchCountLine[] = []): Record<string, BatchEntry> {
  return Object.fromEntries(batches.filter((b) => b.full || b.partial).map((b) => [b.key, { full: b.full ? String(b.full) : '', partial: b.partial }]));
}

/**
 * The batches for a correction to a saved count: the ones saved on it keep what was in them that
 * day; batches made since are added from today's recipes.
 */
export function batchesForEdit(saved: BatchCountLine[] = [], current: BatchCountLine[]): BatchCountLine[] {
  const keys = new Set(saved.map((b) => b.key));
  return [...saved.map((b) => ({ ...b, full: 0, partial: 0 })), ...current.filter((b) => !keys.has(b.key))];
}

/** Keeps only what a batch line should hold, so an odd stored row never breaks the screen. */
export function cleanBatchLine(raw: unknown): BatchCountLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || typeof r.name !== 'string') return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
  const yieldAt = num(r.yieldMl);
  if (yieldAt <= 0) return null;
  const parts = Array.isArray(r.parts)
    ? r.parts
        .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as Record<string, unknown>).itemId === 'string')
        .map((p) => ({ itemId: p.itemId as string, units: Math.max(0, num(p.units)) }))
        .slice(0, 60)
    : [];
  return {
    key: r.key.slice(0, 120),
    name: r.name.slice(0, 140),
    detail: typeof r.detail === 'string' ? r.detail.slice(0, 120) : '',
    yieldMl: yieldAt,
    cost: Math.max(0, num(r.cost)),
    full: Math.max(0, Math.floor(num(r.full))),
    partial: Math.min(Math.max(0, num(r.partial)), 0.9),
    parts,
  };
}

/** For the count sheet and reports: "2.5 batches", "1 batch". */
export function formatBatches(n: number): string {
  const shown = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  return `${shown} batch${Math.abs(n) === 1 ? '' : 'es'}`;
}

/** A batch for the voice and count-sheet readers: counted in whole batches plus tenths, like a bottle. */
export function batchVoiceItem(b: Pick<BatchCountLine, 'key' | 'name' | 'yieldMl'>): VoiceItem {
  return { id: b.key, name: b.name, type: 'House batch', format: 'bottle', sizeMl: b.yieldMl, unitsPerCase: null, batch: true };
}
