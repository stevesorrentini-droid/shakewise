import { test, expect } from '@playwright/test';
import { combineReports } from '../../src/lib/combined-report';
import { inventoryReport, inventoryTotals } from '../../src/lib/export-report';
import type { InventoryCount } from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';

// The bar's numbers for the bar and kitchen file. (combined-report.ts is the same file in Searwise,
// where the merging itself is unit-tested in full.)

const bt = { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, par: 3 } as unknown as PriceItem;
const line = (full: number, received = 0) => ({ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit' as const, type: 'Bourbon', format: 'bottle' as const, sizeMl: 750, unitsPerCase: null, cost: 27, full, partial: 0, received });
const prev: InventoryCount = { id: 'p', countedAt: '2026-11-24T23:00:00Z', note: '', lines: [line(3)], sales: [] };
const cur: InventoryCount = { id: 'c', countedAt: '2026-12-01T23:00:00Z', note: '', lines: [line(1, 2)], sales: [] };

test('the bar’s totals: on hand, to order, used; nothing called unaccounted without drinks sold', () => {
  expect(inventoryTotals(cur, prev, [bt], [])).toEqual({
    countedAt: cur.countedAt,
    previousAt: prev.countedAt,
    onHand: 27,
    toOrder: 54,
    orderItems: 1,
    used: 108,
    explained: null,
    unaccounted: null,
  });
  expect(inventoryTotals(prev, null, [bt], []).used).toBeNull();
});

test('bar and kitchen together: an overview first, then each app’s tables under its name', () => {
  const kitchen = {
    report: { title: 'Kitchen inventory', subtitle: '', fileName: 'k', summary: [], sections: [{ title: 'Count', columns: [], rows: [] }] },
    totals: { countedAt: '2026-12-01T22:00:00Z', previousAt: null, onHand: 291.6, toOrder: 129.6, orderItems: 1, used: null, explained: null, unaccounted: null },
  };
  const r = combineReports({ report: inventoryReport(cur, prev, [bt], []), totals: inventoryTotals(cur, prev, [bt], []) }, kitchen, 'Test Bar');
  expect(r.sections.map((s) => s.title)).toEqual(['Overview', 'Bar · Count', 'Bar · Value by category', 'Bar · Order list', 'Bar · Usage and variance', 'Bar · Drinks sold', 'Kitchen · Count']);
  expect(r.sections[0].rows[0]).toEqual(['On hand', 27, 291.6, 318.6]);
  expect(r.fileName).toBe('Bar and kitchen inventory - Test Bar - 2026-12-01');
});
