import { test, expect } from '@playwright/test';
import { monthCost, monthPct, monthSalesTotal, readMonthSheet, sheetChecks, type MonthTotals } from '../../src/lib/month-totals';
import { compareBuckets, compareWithSheets, costPct } from '../../src/lib/compare';
import type { InventoryCount } from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';

// Add a past month: reading a bar's own month-end sheet, and its month on the comparison chart.

// The layout a manager keeps: one column, "label: $amount" (numbers made up).
const SHEET = [
  '## Sheet: Sheet1',
  'November Inventory Breakdown:',
  '"October Ending Inventory: $20,000.00"',
  '"November Purchases: $5,000.00"',
  '"November Ending Inventory: $19,500.00"',
  'Keg Transferred to Banquets: $50.00',
  '"Total Beverage Cost: $5,450.00"',
  'November Beverage Sales:',
  '"Liquor Sales: $8,000.00"',
  '"Wine Sales: $6,000.00"',
  '"Beer Sales: $4,000.00"',
  '"Total Beverage Sales: $18,000.00"',
  'November Beverage Cost Percentage: 30.28%',
].join('\n');

test.describe('Reading a month-end sheet', () => {
  test('reads every number, the month and the transfer, and agrees with the sheet’s own sums', () => {
    const r = readMonthSheet(SHEET, '2026-12-30');
    expect(r.month).toBe('2026-11');
    expect(r.totals).toMatchObject({ opening: 20000, purchases: 5000, closing: 19500, otherOut: 50, otherNote: 'Keg Transferred to Banquets' });
    expect(r.totals.sales).toEqual({ spirit: 8000, wine: 6000, beer: 4000, other: 0 });
    expect(r.stated).toEqual({ salesTotal: 18000, cost: 5450, pct: 0.3028 });
    expect(monthCost(r.totals)).toBe(5450);
    expect(monthSalesTotal(r.totals)).toBe(18000);
    expect(monthPct(r.totals)).toBeCloseTo(0.302778, 5);
    expect(sheetChecks(r.totals, r.stated)).toEqual([]);
  });

  test('a label and its amount in side-by-side cells, with the year written in', () => {
    const text = ['## Sheet: March', 'March 2026,', 'Beginning inventory,"$1,000.00"', 'Purchases,400', 'Ending inventory,900', 'Bar sales,"2,000"'].join('\n');
    const r = readMonthSheet(text, '2026-12-30');
    expect(r.month).toBe('2026-03');
    expect(r.totals).toMatchObject({ opening: 1000, purchases: 400, closing: 900, otherOut: 0 });
    expect(r.totals.sales.other).toBe(2000);
    expect(monthPct(r.totals)).toBeCloseTo(0.25, 5);
  });

  test('a month later than today is last year’s', () => {
    expect(readMonthSheet(SHEET, '2027-01-05').month).toBe('2026-11');
  });

  test('says where the sheet’s own totals disagree with its lines', () => {
    const r = readMonthSheet(SHEET.replace('$18,000.00', '$18,500.00'), '2026-12-30');
    expect(sheetChecks(r.totals, r.stated)).toEqual([
      "The sheet's total sales are $18,500.00, but its categories add up to $18,000.00.",
    ]);
  });

  test('a sheet with nothing it knows finds nothing', () => {
    expect(readMonthSheet('## Sheet: S\nHello,there', '2026-12-30').found).toBe(0);
  });
});

const items = [{ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 30, menu_price: 10 }] as PriceItem[];
const c = (id: string, day: string, full: number, sold = 0): InventoryCount => ({
  id,
  countedAt: new Date(`${day}T12:00:00`).toISOString(),
  note: '',
  lines: [{ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 30, full, partial: 0, received: 0 }],
  sales: sold ? [{ key: 'item:bt', name: 'Buffalo Trace', sold }] : [],
});
const nov: MonthTotals = { month: '2026-11', opening: 20000, purchases: 5000, closing: 19500, otherOut: 50, otherNote: '', sales: { spirit: 8000, wine: 6000, beer: 4000, other: 0 }, source: 'nov.xlsx' };

test.describe('Sheet months on the comparison chart', () => {
  test('a sheet month takes the place of counts ending in it; other months stay from counts', () => {
    // Oct 31 → Nov 30 (2 bottles used) → Dec 20 (1 used): November has a sheet, December is from counts.
    const counts = [c('a', '2026-10-31', 10), c('b', '2026-11-30', 8, 20), c('d', '2026-12-20', 7, 10)];
    const plain = compareBuckets(counts, [], items, 'month');
    const withSheet = compareWithSheets(counts, [], items, 'month', [nov]);
    expect(withSheet.map((b) => b.key)).toEqual(['2026-11', '2026-12']);
    expect(withSheet[0]).toMatchObject({ sheetMonths: 1, periods: 1 });
    expect(costPct(withSheet[0], 'all')).toBeCloseTo(5450 / 18000, 6);
    expect(costPct(withSheet[0], 'spirit')).toBeNull();
    expect(withSheet[1].used.all).toBeCloseTo(plain[1].used.all, 6);
    expect(withSheet[1].sheetMonths ?? 0).toBe(0);
  });

  test('a quarter adds its sheet month to its counted months', () => {
    const counts = [c('a', '2026-11-30', 10), c('d', '2026-12-20', 7, 10)];
    const months = compareWithSheets(counts, [], items, 'month', [nov]);
    const [q] = compareWithSheets(counts, [], items, 'quarter', [nov]);
    expect(q.key).toBe('2026-Q4');
    expect(q.sheetMonths).toBe(1);
    expect(q.used.all).toBeCloseTo(months[0].used.all + months[1].used.all, 6);
    expect(q.sales.all).toBeCloseTo(months[0].sales.all + months[1].sales.all, 6);
  });

  test('with no sheets it is the same as before', () => {
    const counts = [c('a', '2026-10-31', 10), c('b', '2026-11-30', 8, 20)];
    expect(compareWithSheets(counts, [], items, 'quarter', [])).toEqual(compareBuckets(counts, [], items, 'quarter'));
  });
});
