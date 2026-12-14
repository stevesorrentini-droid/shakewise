import { test, expect } from '@playwright/test';
import { bucketLabel, bucketOf, compareBuckets, costPct, usedShares } from '../../src/lib/compare';
import type { SavedCocktail } from '../../src/lib/cocktails';
import type { InventoryCount } from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';

// Gin $30 (1 L) and Campari $30 (1 L), each $10 a pour on its own; a Negroni of 1 oz each sells for $15.
const items = [
  { id: 'gin', name: 'Gin', category: 'spirit', type: 'Gin', format: 'bottle', size_ml: 1000, cost: 30, menu_price: 10, pour_oz: 1.5 },
  { id: 'red', name: 'House Red', category: 'wine', type: 'Red', format: 'bottle', size_ml: 750, cost: 20, menu_price: 12, pour_oz: 5 },
] as PriceItem[];
const negroni = {
  id: 'neg',
  name: 'Negroni',
  sellPrice: '15',
  targetPct: '20',
  rows: [
    { id: 'r1', name: 'Gin', quantity: '1', unit: 'oz', price: '', size: '', buyUnit: 'ml', priceItemId: 'gin' },
    { id: 'r2', name: 'House Red', quantity: '1', unit: 'oz', price: '', size: '', buyUnit: 'ml', priceItemId: 'red' },
  ],
} as unknown as SavedCocktail;

const line = (id: string, category: 'spirit' | 'wine', cost: number, full: number) => ({
  itemId: id, name: id, category, type: '', format: 'bottle' as const, sizeMl: 750, unitsPerCase: null, cost, full, partial: 0, received: 0,
});
const c = (id: string, day: string, gin: number, red: number, sales: InventoryCount['sales'] = []): InventoryCount => ({
  id,
  countedAt: new Date(`${day}T12:00:00`).toISOString(),
  note: '',
  lines: [line('gin', 'spirit', 30, gin), line('red', 'wine', 20, red)],
  sales,
});

test.describe('Compare beverage cost', () => {
  test('a count falls in its month, quarter and year', () => {
    const iso = new Date('2026-11-30T12:00:00').toISOString();
    expect(bucketOf(iso, 'month')).toBe('2026-11');
    expect(bucketOf(iso, 'quarter')).toBe('2026-Q4');
    expect(bucketOf(iso, 'year')).toBe('2026');
    expect(bucketLabel('2026-Q4')).toBe('Q4 2026');
    expect(bucketLabel('2026')).toBe('2026');
  });

  test('periods add up by month, quarter and year', () => {
    const counts = [
      c('a', '2026-09-30', 10, 10),
      c('b', '2026-10-31', 8, 9, [{ key: 'item:gin', name: 'Gin', sold: 20 }]),
      c('d', '2026-11-30', 6, 9, [{ key: 'item:gin', name: 'Gin', sold: 20 }]),
    ];
    const months = compareBuckets(counts, [], items, 'month');
    expect(months.map((b) => b.key)).toEqual(['2026-10', '2026-11']);
    // 2 gin bottles ($60) and 1 red ($20) in October on 20 × $10 of gin sales.
    expect(months[0].used.all).toBeCloseTo(80);
    expect(costPct(months[0], 'spirit')).toBeCloseTo(0.3);
    // Wine went out but no wine was sold: no wine % (rather than a made-up one).
    expect(costPct(months[0], 'wine')).toBeNull();
    const quarters = compareBuckets(counts, [], items, 'quarter');
    expect(quarters).toHaveLength(1);
    expect(quarters[0].periods).toBe(2);
    expect(quarters[0].used.spirit).toBeCloseTo(120);
    expect(costPct(quarters[0], 'all')).toBeCloseTo(140 / 400);
  });

  test("a cocktail's price is shared out by what its bottles cost", () => {
    // 10 Negronis: 10 oz of gin ($8.87) and 10 oz of red ($7.89) → $150 split 52.9% / 47.1%.
    const counts = [c('a', '2026-11-01', 10, 10), c('b', '2026-11-08', 9, 9, [{ key: 'cocktail:neg', name: 'Negroni', sold: 10 }])];
    const [nov] = compareBuckets(counts, [negroni], items, 'month');
    expect(nov.sales.all).toBeCloseTo(150);
    expect(nov.sales.spirit + nov.sales.wine).toBeCloseTo(150);
    expect(nov.sales.spirit / nov.sales.wine).toBeCloseTo((30 / 1000) / (20 / 750), 3);
    expect(costPct(nov, 'spirit')).toBeCloseTo(30 / nov.sales.spirit);
  });

  test('where it went: each category’s share of what was used, largest first', () => {
    const counts = [c('a', '2026-11-01', 10, 10), c('b', '2026-11-08', 7, 9)];
    const [nov] = compareBuckets(counts, [], items, 'month');
    expect(usedShares(nov).map((s) => [s.category, Math.round(s.share * 100)])).toEqual([['spirit', 82], ['wine', 18]]);
    expect(nov.periodsWithoutSales).toBe(1);
    expect(costPct(nov, 'all')).toBeNull();
  });
});
