import { test, expect } from '@playwright/test';
import {
  batchEntries,
  batchesForEdit,
  batchVoiceItem,
  cleanBatchLine,
  countableBatches,
  draftBatchLines,
  formatBatches,
} from '../../src/lib/batch-count';
import { blankBatch, blankCocktail, ingredient, type SavedCocktail } from '../../src/lib/cocktails';
import { cleanDraft } from '../../src/lib/count-drafts';
import { inventoryReport } from '../../src/lib/export-report';
import { batchOnHand, countValue, inBatches, lineFor, usageBetween, type BatchCountLine, type InventoryCount } from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';
import { amountLabel, itemsForPrompt } from '../../src/lib/voice-count';

const tequila: PriceItem = { id: 'teq', name: 'Espolòn Blanco', category: 'spirit', type: 'Tequila', format: 'bottle', size_ml: 1000, cost: 30, units_per_case: null };
const tripleSec: PriceItem = { id: 'ts', name: 'Triple sec', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 750, cost: 15, units_per_case: null };
const bourbon: PriceItem = { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, units_per_case: null };
const items = [tequila, tripleSec, bourbon];

/** 2 oz tequila, 1 oz triple sec, 1 oz lime ($8 a quart-ish bottle of juice), batched into 1 L bottles with no water. */
const margarita = (): SavedCocktail => ({
  ...blankCocktail(),
  id: 'marg',
  name: 'Margarita',
  rows: [
    { ...ingredient('Espolòn Blanco', '2', 'oz', '', '', 'ml'), priceItemId: 'teq' },
    { ...ingredient('Triple sec', '1', 'oz', '', '', 'ml'), priceItemId: 'ts' },
    ingredient('Lime juice', '1', 'oz', '8', '32', 'oz'),
  ],
  batchPlans: [{ id: 'litre', target: 'container', containerMl: 1000, drinks: 20, dilutionPct: 0, leaveOut: [] }],
});

/** A whole bottle of Buffalo Trace and $1 of brown butter, makes 700 ml. */
const infusion = (): SavedCocktail => ({
  ...blankBatch(),
  id: 'fatwash',
  name: 'Brown butter bourbon',
  rows: [{ ...ingredient('Buffalo Trace', '750', 'ml', '', '', 'ml'), priceItemId: 'bt' }, ingredient('Brown butter', '2', 'oz', '1', '2', 'oz')],
  batch: { yieldAmount: '700', yieldUnit: 'ml' },
});

/** $2 of sugar, no bottles in it, makes 1 L. */
const syrup = (): SavedCocktail => ({
  ...blankBatch(),
  id: 'syrup',
  name: 'Demerara syrup',
  rows: [ingredient('Demerara sugar', '16', 'oz', '4', '32', 'oz'), ingredient('Water', '16', 'oz', '0', '1', 'L')],
  batch: { yieldAmount: '1', yieldUnit: 'L' },
});

const count = (o: Partial<InventoryCount>): InventoryCount => ({ id: 'c', countedAt: '2026-12-10T12:00:00Z', note: '', lines: [], sales: [], ...o });

test.describe('Batches that can be counted', () => {
  test('house-made recipes with a yield, then batches from the Batches tab', () => {
    const list = countableBatches([margarita(), infusion(), syrup()], items);
    expect(list.map((b) => b.key)).toEqual(['recipe:fatwash', 'recipe:syrup', 'plan:marg:litre']);
    expect(list.map((b) => b.name)).toEqual(['Brown butter bourbon', 'Demerara syrup', 'Margarita batch']);
  });

  test('a house-made recipe: its yield, cost to make, and the bottles in it', () => {
    const fatwash = countableBatches([infusion()], items)[0];
    expect(fatwash).toMatchObject({ yieldMl: 700, cost: 28, full: 0, partial: 0, detail: 'House-made · makes 700 ml' });
    expect(fatwash.parts).toEqual([{ itemId: 'bt', units: 1 }]);
  });

  test('a 1 L margarita batch holds half a bottle of tequila and a third of the triple sec', () => {
    const batch = countableBatches([margarita()], items)[0];
    expect(batch.yieldMl).toBeCloseTo(1000, 6);
    expect(batch.detail).toBe('1 L bottle · no water');
    const parts = Object.fromEntries(batch.parts.map((p) => [p.itemId, p.units]));
    expect(parts.teq).toBeCloseTo(0.5, 3);
    expect(parts.ts).toBeCloseTo(1 / 3, 3);
    // $15 of tequila, $5 of triple sec, $2.11 of lime.
    expect(batch.cost).toBeCloseTo(22.11, 2);
  });

  test('a batch that uses a house-made ingredient counts that recipe’s bottles too', () => {
    const of: SavedCocktail = {
      ...blankCocktail(),
      id: 'of',
      name: 'Brown Butter Old Fashioned',
      rows: [{ ...ingredient('Brown butter bourbon', '2', 'oz', '', '', 'ml'), batchId: 'fatwash' }],
      batchPlans: [{ id: 'p', target: 'drinks', containerMl: 1000, drinks: 35, dilutionPct: 0, leaveOut: [] }],
    };
    const batch = countableBatches([of, infusion()], items).find((b) => b.key === 'plan:of:p')!;
    // 35 × 2 oz = 2,070 ml of the infusion; each 700 ml of it is a bottle of Buffalo Trace.
    expect(batch.parts[0].itemId).toBe('bt');
    expect(batch.parts[0].units).toBeCloseTo((35 * 59.147) / 700, 2);
  });

  test('no yield yet, or nothing in the batch: nothing to count', () => {
    const noYield = { ...infusion(), batch: { yieldAmount: '', yieldUnit: 'L' as const } };
    const empty = { ...margarita(), rows: [] };
    expect(countableBatches([noYield, empty], items)).toEqual([]);
  });

  test('an ingredient with no price yet: the batch still counts, at no cost', () => {
    const noPrice = { ...margarita(), rows: [...margarita().rows, ingredient('Agave', '0.5', 'oz', '', '', 'ml')] };
    expect(countableBatches([noPrice], items)[0].cost).toBe(0);
  });
});

test.describe('Batches on a count', () => {
  const blank = countableBatches([margarita(), infusion()], items);

  test('typed like a bottle: full plus tenths, nothing typed is none', () => {
    const lines = draftBatchLines(blank, { 'plan:marg:litre': { full: '2', partial: 0.5 } });
    expect(lines.map((b) => batchOnHand(b))).toEqual([0, 2.5]);
    expect(batchOnHand({ full: 1, partial: 4 })).toBe(1.9);
  });

  test('worth what they cost to make, and part of what the count is worth', () => {
    const batches = draftBatchLines(blank, { 'plan:marg:litre': { full: '2', partial: 0 }, 'recipe:fatwash': { full: '0', partial: 0.5 } });
    const value = countValue([{ ...lineFor(tequila), full: 1 }], batches);
    expect(value.batches).toBeCloseTo(2 * 22.11 + 0.5 * 28, 1);
    expect(value.total).toBeCloseTo(30 + value.batches, 6);
  });

  test('the liquor in them, per bottle', () => {
    const batches = draftBatchLines(blank, { 'plan:marg:litre': { full: '2', partial: 0 }, 'recipe:fatwash': { full: '1', partial: 0 } });
    const inside = inBatches(batches);
    expect(inside.get('teq')).toBeCloseTo(1, 3);
    expect(inside.get('ts')).toBeCloseTo(0.6667, 3);
    expect(inside.get('bt')).toBe(1);
  });

  test('batching ahead is not "used": 2 L of margarita made since the last count still has its tequila', () => {
    const before = count({ countedAt: '2026-12-03T12:00:00Z', lines: [{ ...lineFor(tequila), full: 3 }] });
    const shelf = [{ ...lineFor(tequila), full: 1 }];
    const batches = draftBatchLines(blank, { 'plan:marg:litre': { full: '2', partial: 0 } });
    const without = usageBetween(before, count({ lines: shelf }));
    const withBatches = usageBetween(before, count({ lines: shelf, batches }));
    expect(without[0].used).toBe(2);
    expect(withBatches[0]).toMatchObject({ start: 3, end: 2, used: 1, startInBatches: 0, endInBatches: 1 });
  });

  test('a batch used up since the last count is used', () => {
    const batches = draftBatchLines(blank, { 'plan:marg:litre': { full: '2', partial: 0 } });
    const before = count({ countedAt: '2026-12-03T12:00:00Z', lines: [{ ...lineFor(tequila), full: 1 }], batches });
    const after = usageBetween(before, count({ lines: [{ ...lineFor(tequila), full: 1 }] }));
    expect(after[0]).toMatchObject({ start: 2, end: 1, used: 1 });
  });

  test('correcting a saved count keeps what its batches held that day, and adds batches made since', () => {
    const saved: BatchCountLine[] = [{ ...blank[1], cost: 18, full: 2, partial: 0.5 }];
    const forEdit = batchesForEdit(saved, blank);
    expect(forEdit.map((b) => [b.key, b.cost, b.full])).toEqual([
      ['plan:marg:litre', 18, 0],
      ['recipe:fatwash', 28, 0],
    ]);
    expect(batchEntries(saved)).toEqual({ 'plan:marg:litre': { full: '2', partial: 0.5 } });
  });

  test('a stored batch line is checked: junk is dropped, numbers are kept in range', () => {
    expect(cleanBatchLine(null)).toBeNull();
    expect(cleanBatchLine({ key: 'k', name: 'x', yieldMl: 0 })).toBeNull();
    const clean = cleanBatchLine({ key: 'k', name: 'Syrup', yieldMl: 1000, cost: '2', full: 1.7, partial: 5, parts: [{ itemId: 'bt', units: -1 }, { nope: 1 }] });
    expect(clean).toEqual({ key: 'k', name: 'Syrup', detail: '', yieldMl: 1000, cost: 2, full: 1, partial: 0.9, parts: [{ itemId: 'bt', units: 0 }] });
  });

  test('a count in progress keeps its batches when saved to the account', () => {
    const draft = cleanDraft({ date: '2026-12-10', entries: {}, batches: { 'plan:marg:litre': { full: '2x', partial: 3 }, bad: 'no' } });
    expect(draft?.batches).toEqual({ 'plan:marg:litre': { full: '2', partial: 0.9 } });
  });

  test('"2.5 batches", "1 batch"', () => {
    expect(formatBatches(2.5)).toBe('2.5 batches');
    expect(formatBatches(1)).toBe('1 batch');
  });
});

test.describe('Counting batches by voice', () => {
  test('the reader is told it is a batch, and how big one is', () => {
    const item = batchVoiceItem({ key: 'plan:marg:litre', name: 'Margarita batch', yieldMl: 1000 });
    expect(itemsForPrompt([item])).toBe('plan:marg:litre | Margarita batch | house batch | one batch is 1 L | full batches + tenths of the open one');
    expect(amountLabel(item, 2, 0.5)).toBe('2 batches + .5 open');
    expect(amountLabel(item, 1, 0)).toBe('1 batch');
  });
});

test.describe('In the download', () => {
  test('a Batches section, its value in the total, and liquor in batches noted on usage', () => {
    const blank = countableBatches([margarita()], items);
    const before = count({ countedAt: '2026-12-03T12:00:00Z', lines: [{ ...lineFor(tequila), full: 3 }] });
    const now = count({ lines: [{ ...lineFor(tequila), full: 1 }], batches: draftBatchLines(blank, { 'plan:marg:litre': { full: '2', partial: 0 } }) });
    const report = inventoryReport(now, before, items, [margarita()]);
    const batches = report.sections.find((s) => s.title === 'Batches')!;
    expect(batches.rows[0]).toEqual(['Margarita batch', '1 L bottle · no water', 2, 0, 2, expect.closeTo(22.11, 2), expect.closeTo(44.23, 1)]);
    // The Count section totals bottles only; Value by category adds the batches.
    expect(report.sections[0].total?.[9]).toBe(30);
    const byCategory = report.sections.find((s) => s.title === 'Value by category')!;
    expect((byCategory.rows.at(-1) as unknown[])[0]).toBe('Batches');
    expect(byCategory.total?.[2]).toBeCloseTo(30 + 44.23, 1);
    expect(report.sections.find((s) => s.title === 'Usage and variance')?.note).toContain('liquor in counted batches');
  });

  test('no batches counted: the download is as it was', () => {
    const report = inventoryReport(count({ lines: [{ ...lineFor(tequila), full: 1 }] }), null, items, []);
    expect(report.sections.map((s) => s.title)).toEqual(['Count', 'Value by category', 'Order list']);
  });
});
