import { test, expect } from '@playwright/test';
import {
  countValue,
  expectedUsage,
  formatUnits,
  lineFor,
  onHand,
  orderList,
  summarizeVariance,
  usageBetween,
  variance,
  type CountLine,
  type InventoryCount,
} from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';
import type { SavedCocktail } from '../../src/lib/cocktails';

const item = (o: Partial<PriceItem>): PriceItem => ({
  id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, units_per_case: null, ...o,
});
const line = (o: Partial<PriceItem>, counted: Partial<CountLine> = {}): CountLine => ({ ...lineFor(item(o)), ...counted });
const count = (lines: CountLine[], sales: InventoryCount['sales'] = []): InventoryCount => ({ id: 'c', countedAt: '2026-12-01', note: '', lines, sales });

test.describe('Counting', () => {
  test('bottles: full plus tenths of the open one', () => {
    expect(onHand(line({}, { full: 3, partial: 0.4 }))).toBe(3.4);
    expect(onHand(line({}, { full: 0, partial: 0 }))).toBe(0);
  });

  test('a partial can never be a whole extra bottle (0.9 is the most)', () => {
    expect(onHand(line({}, { full: 1, partial: 3 }))).toBe(1.9);
  });

  test('cases: full cases plus loose cans', () => {
    const lager = line({ category: 'beer', format: 'case', size_ml: 355, units_per_case: 24, cost: 28 }, { full: 2, partial: 6 });
    expect(onHand(lager)).toBe(2.25);
  });

  test('negative typing never makes negative stock', () => {
    expect(onHand(line({}, { full: -2, partial: -0.5 }))).toBe(0);
  });

  test('stock value, in total and by category', () => {
    const value = countValue([
      line({ id: 'a', cost: 27 }, { full: 3, partial: 0.4 }), // 91.80
      line({ id: 'b', category: 'wine', cost: 12 }, { full: 6 }), // 72
      line({ id: 'c', category: 'beer', format: 'keg', size_ml: 58673.84, cost: 189 }, { full: 1, partial: 0.5 }), // 283.50
    ]);
    expect(value.total).toBeCloseTo(447.3, 2);
    expect(value.byCategory.map((c) => [c.category, Math.round(c.value * 100) / 100])).toEqual([
      ['spirit', 91.8],
      ['wine', 72],
      ['beer', 283.5],
    ]);
  });
});

test.describe('Order list', () => {
  test('orders whole bottles back up to par, rounding up', () => {
    const lines = [line({ id: 'a', name: 'Buffalo Trace' }, { full: 1, partial: 0.4 }), line({ id: 'b', name: 'Campari' }, { full: 4 })];
    const list = orderList(lines, new Map([['a', 3], ['b', 4]]));
    expect(list.map((o) => [o.name, o.order])).toEqual([['Buffalo Trace', 2]]); // 3 − 1.4 = 1.6 → 2
  });

  test('no par, or a par of 0, is never on the list', () => {
    const lines = [line({ id: 'a' }, { full: 0 }), line({ id: 'b' }, { full: 0 })];
    expect(orderList(lines, new Map([['a', null], ['b', 0]]))).toEqual([]);
  });

  test('exactly at par is not short (1.9 + a tenth does not trigger an order)', () => {
    expect(orderList([line({ id: 'a' }, { full: 1, partial: 0.9 })], new Map([['a', 1.9]]))).toEqual([]);
  });
});

test.describe('Usage and variance', () => {
  const negroni: SavedCocktail = {
    id: 'neg',
    name: 'Negroni',
    sellPrice: '13',
    targetPct: '20',
    rows: [
      { id: 'r1', name: 'Gin', quantity: '1', unit: 'oz', price: '', size: '', buyUnit: 'ml', priceItemId: 'gin' },
      { id: 'r2', name: 'Campari', quantity: '1', unit: 'oz', price: '', size: '', buyUnit: 'ml', priceItemId: 'cam' },
      { id: 'r3', name: 'Bitters', quantity: '2', unit: 'dash', price: '', size: '', buyUnit: 'dash' },
    ],
  };
  const gin = item({ id: 'gin', name: 'Gin', size_ml: 750, cost: 30 });
  const campari = item({ id: 'cam', name: 'Campari', size_ml: 1000, cost: 31 });

  test('used = start + received − end', () => {
    const before = count([line({ id: 'gin' }, { full: 2, partial: 0.5 })]);
    const after = count([line({ id: 'gin' }, { full: 3, partial: 0.2, received: 2 })]);
    expect(usageBetween(before, after)).toMatchObject([{ itemId: 'gin', start: 2.5, received: 2, end: 3.2, used: 1.3 }]);
  });

  test('a bottle added since the last count has no starting point, so it is left out', () => {
    const before = count([line({ id: 'gin' }, { full: 1 })]);
    const after = count([line({ id: 'gin' }, { full: 1 }), line({ id: 'new' }, { full: 2 })]);
    expect(usageBetween(before, after).map((u) => u.itemId)).toEqual(['gin']);
  });

  test('expected use from cocktails sold: 1 oz each of gin and Campari per Negroni; dashes ignored', () => {
    const expected = expectedUsage([{ key: 'cocktail:neg', name: 'Negroni', sold: 50 }], [negroni], [gin, campari]);
    // 50 oz = 1478.68 ml: 1.97 of a 750 ml bottle, 1.48 of a liter
    expect(expected.get('gin')).toBeCloseTo(1.9716, 3);
    expect(expected.get('cam')).toBeCloseTo(1.4787, 3);
  });

  test('expected use from bottles sold on their own: the pour, or one can of beer', () => {
    const bourbon = item({ id: 'bt', pour_oz: 2 });
    const cans = item({ id: 'ml', category: 'beer', format: 'case', size_ml: 355, units_per_case: 24, cost: 28 });
    const expected = expectedUsage(
      [{ key: 'item:bt', name: 'Buffalo Trace', sold: 25 }, { key: 'item:ml', name: 'Miller Lite', sold: 36 }],
      [],
      [bourbon, cans],
    );
    expect(expected.get('bt')).toBeCloseTo(1.9716, 3); // 50 oz of a 750
    expect(expected.get('ml')).toBe(1.5); // 36 cans = 1.5 cases
  });

  test('variance: the biggest dollar gap first; positive means more went out than was sold', () => {
    const usage = usageBetween(
      count([line({ id: 'gin', cost: 30 }, { full: 4 }), line({ id: 'cam', cost: 31 }, { full: 3 })]),
      count([line({ id: 'gin', cost: 30 }, { full: 1 }), line({ id: 'cam', cost: 31 }, { full: 1, partial: 0.5 })]),
    );
    const expected = expectedUsage([{ key: 'cocktail:neg', name: 'Negroni', sold: 50 }], [negroni], [gin, campari]);
    const rows = variance(usage, expected);
    expect(rows.map((r) => r.itemId)).toEqual(['gin', 'cam']);
    expect(rows[0].gap).toBeCloseTo(1.0284, 3); // used 3, expected 1.97: about a bottle unaccounted for
    expect(rows[0].gapValue).toBeCloseTo(30.85, 2);
    expect(rows[0].gapPct).toBeCloseTo(0.5216, 3);
    const total = summarizeVariance(rows, new Map([['gin', 30], ['cam', 31]]));
    expect(total.gapValue).toBeCloseTo(30.85 + 0.6603, 1);
  });

  test('no sales entered: everything used is a gap, with no % (nothing was expected)', () => {
    const rows = variance([{ itemId: 'gin', name: 'Gin', start: 2, received: 0, end: 1, used: 1, cost: 30, startInBatches: 0, endInBatches: 0 }], new Map());
    expect(rows[0]).toMatchObject({ gap: 1, gapValue: 30, gapPct: null });
  });
});

test('money below zero reads like money', async () => {
  const { formatMoney } = await import('../../src/lib/costing');
  expect(formatMoney(-2.64)).toBe('−$2.64');
  expect(formatMoney(-0.001)).toBe('$0.00');
  expect(formatMoney(41.075)).toBe('$41.08');
});

test('units read naturally', () => {
  expect(formatUnits(1, 'bottle')).toBe('1 bottle');
  expect(formatUnits(3.4, 'bottle')).toBe('3.4 bottles');
  expect(formatUnits(2.25, 'case')).toBe('2.25 cases');
  expect(formatUnits(1, 'keg')).toBe('1 keg');
});
