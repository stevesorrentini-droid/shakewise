import { test, expect } from '@playwright/test';
import { inventoryReport, inventoryTotals } from '../../src/lib/export-report';
import { lineFor, summarizeVariance, usageBetween, variance, type InventoryCount } from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';
import {
  entriesBetween,
  loggedAtFor,
  wasteAmountText,
  wasteBetween,
  wasteByReason,
  wasteInputUnit,
  wasteValue,
  type WasteEntry,
} from '../../src/lib/waste';

const item = (o: Partial<PriceItem>): PriceItem => ({
  id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, units_per_case: null, ...o,
});
const bt = item({});
const ml = item({ id: 'ml', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28 });
const keg = item({ id: 'kg', name: 'House lager keg', category: 'beer', format: 'keg', size_ml: 58674, cost: 150 });
const items = [bt, ml];

const entry = (o: Partial<WasteEntry>): WasteEntry => ({
  id: Math.random().toString(36),
  itemId: 'bt',
  name: 'Buffalo Trace',
  amount: 1,
  unitCost: 27,
  reason: 'kitchen',
  note: '',
  loggedAt: '2026-11-28T18:00:00.000Z',
  createdAt: '2026-11-28T18:00:00.000Z',
  userId: null,
  ...o,
});

const count = (id: string, at: string, counted: Record<string, [number, number, number?]>, sales: InventoryCount['sales'] = []): InventoryCount => ({
  id,
  countedAt: at,
  note: '',
  lines: items.map((i) => ({ ...lineFor(i), full: counted[i.id]?.[0] ?? 0, partial: counted[i.id]?.[1] ?? 0, received: counted[i.id]?.[2] ?? 0 })),
  sales,
});
const before = count('before', '2026-11-24T17:00:00.000Z', { bt: [3, 0], ml: [3, 0] });
const now = count('now', '2026-12-01T17:00:00.000Z', { bt: [1, 0.4, 1], ml: [2, 6] }, [{ key: 'item:bt', name: 'Buffalo Trace', sold: 25 }]);

test.describe('What is typed', () => {
  test('bottles and kegs as they are; a case of beer in loose cans', () => {
    expect(wasteInputUnit(bt)).toEqual({ word: 'bottle', plural: 'bottles', perBuyUnit: 1 });
    expect(wasteInputUnit(keg)).toEqual({ word: 'keg', plural: 'kegs', perBuyUnit: 1 });
    expect(wasteInputUnit(ml)).toEqual({ word: 'can', plural: 'cans', perBuyUnit: 24 });
    expect(wasteAmountText(0.5, bt)).toBe('0.5 bottles');
    expect(wasteAmountText(1, bt)).toBe('1 bottle');
    expect(wasteAmountText(0.125, ml)).toBe('3 cans'); // 3 of 24
  });

  test('what it cost: amount × its cost when logged', () => {
    expect(wasteValue({ amount: 0.5, unitCost: 27.75 })).toBe(13.88);
    expect(wasteValue({ amount: 0.125, unitCost: 28 })).toBe(3.5);
  });

  test('when it happened: now for today, midday for an earlier day', () => {
    const now = new Date(2026, 11, 14, 18, 30);
    expect(loggedAtFor('2026-12-14', now)).toBe(now.toISOString());
    expect(loggedAtFor('2026-12-10', now)).toBe(new Date(2026, 11, 10, 12).toISOString());
  });
});

test.describe('Between two counts', () => {
  test('only what was logged after the last count, up to this one', () => {
    const log = [
      entry({ loggedAt: '2026-11-24T16:00:00.000Z', amount: 5 }), // before the last count
      entry({ loggedAt: '2026-11-28T18:00:00.000Z', amount: 1 }),
      entry({ loggedAt: '2026-12-01T17:00:00.000Z', amount: 0.5 }), // the moment of this count: in
      entry({ itemId: 'ml', loggedAt: '2026-11-30T18:00:00.000Z', amount: 0.125 }),
      entry({ loggedAt: '2026-12-02T10:00:00.000Z', amount: 2 }), // after
    ];
    expect([...wasteBetween(log, before.countedAt, now.countedAt)]).toEqual([
      ['bt', 1.5],
      ['ml', 0.125],
    ]);
    expect(entriesBetween(log, before.countedAt, now.countedAt)).toHaveLength(3);
  });

  test('logged waste comes out of the gap, not out of what was used', () => {
    const usage = usageBetween(before, now);
    const rows = variance(usage, new Map([['bt', 1.4787]]), new Map([['bt', 1]]));
    const b = rows.find((r) => r.itemId === 'bt')!;
    expect(b.used).toBe(2.6);
    expect(b.wasted).toBe(1);
    expect(b.gap).toBeCloseTo(0.1213, 4); // 2.6 − 1.4787 − 1
    const sums = summarizeVariance(rows, new Map([['bt', 27], ['ml', 28]]));
    expect(sums.wastedValue).toBe(27);
    expect(sums.gapValue).toBeCloseTo(sums.usedValue - sums.expectedValue - 27, 6);
  });

  test('no waste logged: the gap is as before', () => {
    const usage = usageBetween(before, now);
    const withNone = variance(usage, new Map([['bt', 1.4787]]));
    expect(withNone.find((r) => r.itemId === 'bt')).toMatchObject({ wasted: 0, gap: 1.1213 });
  });

  test('$ by reason, biggest first', () => {
    expect(wasteByReason([entry({ reason: 'spill', amount: 0.25 }), entry({ reason: 'kitchen', amount: 1 }), entry({ reason: 'spill', amount: 0.25 })])).toEqual([
      { reason: 'kitchen', value: 27, count: 1 },
      { reason: 'spill', value: 13.5, count: 2 },
    ]);
  });
});

test.describe('In the count download', () => {
  const log = [
    entry({ amount: 1, reason: 'kitchen', note: 'bourbon glaze', loggedAt: '2026-11-28T18:00:00.000Z' }),
    entry({ itemId: 'ml', name: 'Miller Lite', amount: 0.125, unitCost: 28, reason: 'broken', loggedAt: '2026-11-30T18:00:00.000Z' }),
    entry({ amount: 3, loggedAt: '2026-12-05T18:00:00.000Z' }), // after this count: not in it
  ];

  test('usage gets Waste columns, the gap drops by it, and a Waste log section lists what was logged', () => {
    const r = inventoryReport(now, before, items, [], '', log);
    expect(r.sections.map((s) => s.title)).toEqual(['Count', 'Value by category', 'Order list', 'Usage and variance', 'Waste log', 'Drinks sold']);
    const usage = r.sections[3];
    expect(usage.columns.map((c) => c.header)).toEqual([
      'Bottle', 'Start', 'Received', 'End', 'Used', 'Sales explain', 'Waste', 'Gap', 'Unit', 'Used $', 'Sales explain $', 'Waste $', 'Gap $', 'Gap %',
    ]);
    const btRow = usage.rows.find((x) => Array.isArray(x) && x[0] === 'Buffalo Trace') as unknown[];
    expect(btRow[6]).toBe(1); // 1 bottle to the kitchen
    expect(btRow[7]).toBeCloseTo(0.1213, 4); // 2.6 − 1.4787 − 1
    expect(btRow[11]).toBe(27);
    expect(usage.total?.[11]).toBe(30.5); // 27 + 0.125 × 28
    const waste = r.sections[4];
    expect(waste.rows).toEqual([
      ['Sat, Nov 28, 2026', 'Buffalo Trace', '1 bottle', 'To the kitchen', 'bourbon glaze', 27],
      ['Mon, Nov 30, 2026', 'Miller Lite', '3 cans', 'Broken', null, 3.5],
    ]);
    expect(waste.total).toEqual(['Total', null, null, null, null, 30.5]);
    expect(r.summary).toContainEqual(['Waste logged', '$30.50']);
    // The bar + kitchen totals take it out of what's unaccounted too.
    const t = inventoryTotals(now, before, items, [], log);
    const plain = inventoryTotals(now, before, items, []);
    expect(t.unaccounted).toBeCloseTo((plain.unaccounted ?? 0) - 30.5, 2);
  });

  test('nothing logged in the period: the report is as it was', () => {
    const r = inventoryReport(now, before, items, [], '', [log[2]]);
    expect(r.sections.map((s) => s.title)).not.toContain('Waste log');
    expect(r.sections[3].columns.map((c) => c.header)).not.toContain('Waste');
  });
});
