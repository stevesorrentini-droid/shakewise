import { test, expect } from '@playwright/test';
import { newPlan } from '../../src/lib/batch-plan';
import { exampleOldFashioned, ingredient, type SavedCocktail } from '../../src/lib/cocktails';
import type { CountLine, InventoryCount } from '../../src/lib/inventory';
import { areaOf, byVenue, costGlance, glanceFor, viewLabel, whenText, type VenueData } from '../../src/lib/pass';
import type { PriceItem } from '../../src/lib/price-list';

const bourbon: PriceItem = {
  id: 'bt',
  name: 'Buffalo Trace',
  category: 'spirit',
  type: 'Bourbon',
  format: 'bottle',
  size_ml: 750,
  cost: 28,
  units_per_case: null,
  menu_price: 10,
} as PriceItem;

const line = (full: number, partial: number, received = 0): CountLine => ({
  itemId: 'bt',
  name: 'Buffalo Trace',
  category: 'spirit',
  type: 'Bourbon',
  format: 'bottle',
  sizeMl: 750,
  unitsPerCase: null,
  cost: 28,
  full,
  partial,
  received,
});

const count = (id: string, at: string, l: CountLine, sales: InventoryCount['sales'] = []): InventoryCount => ({
  id,
  countedAt: at,
  note: '',
  lines: [l],
  sales,
});

const oldFashioned: SavedCocktail = {
  id: 'of',
  name: 'Old Fashioned',
  sellPrice: '14',
  targetPct: '20',
  rows: [{ ...ingredient('Buffalo Trace', '2', 'oz', '28', '750', 'ml'), priceItemId: 'bt' }],
};

const first = count('c1', '2026-11-28T12:00:00Z', line(4, 0.5));
const data = (over: Partial<VenueData> = {}): VenueData => ({ items: [bourbon], cocktails: [oldFashioned], counts: [], ...over });

test.describe('The Pass: each venue at a glance', () => {
  test('beverage cost %: what went out of the bottles between counts ÷ what those drinks sold for', () => {
    // 4.5 bottles, 1 delivered, 2.3 left: 3.2 bottles used × $28 = $89.60. 30 Old Fashioneds × $14 = $420.
    const latest = count('c2', '2026-12-05T12:00:00Z', line(2, 0.3, 1), [{ key: 'cocktail:of', name: 'Old Fashioned', sold: 30 }]);
    const g = costGlance(data({ counts: [latest, first] }));
    expect(g.kind).toBe('pct');
    if (g.kind !== 'pct') return;
    expect(g.used).toBeCloseTo(89.6, 6);
    expect(g.sales).toBe(420);
    expect(g.pct).toBeCloseTo(0.2133, 4);
    expect([g.from, g.to]).toEqual(['2026-11-28T12:00:00Z', '2026-12-05T12:00:00Z']);
  });

  test('bottles sold on their own count at their menu price', () => {
    const latest = count('c2', '2026-12-05T12:00:00Z', line(2, 0.3, 1), [{ key: 'item:bt', name: 'Buffalo Trace', sold: 42 }]);
    const g = costGlance(data({ counts: [latest, first] }));
    expect(g.kind === 'pct' && g.sales).toBe(420);
  });

  test('two counts with no sales yet: the $ that went out; one count: the shelf; none: nothing', () => {
    const latest = count('c2', '2026-12-05T12:00:00Z', line(2, 0.3, 1));
    expect(costGlance(data({ counts: [latest, first] }))).toMatchObject({ kind: 'used' });
    expect(costGlance(data({ counts: [first] }))).toEqual({ kind: 'shelf', value: 4.5 * 28, at: first.countedAt });
    expect(costGlance(data())).toEqual({ kind: 'none' });
  });

  test('two counts with nothing used between them (both on one day): the shelf and "count again", never $0.00 or 0%', () => {
    const again = count('c2', '2026-11-28T18:00:00Z', line(4, 0.5), [{ key: 'cocktail:of', name: 'Old Fashioned', sold: 30 }]);
    expect(costGlance(data({ counts: [again, first] }))).toEqual({ kind: 'nothing-used', value: 4.5 * 28, from: first.countedAt, to: again.countedAt });
    // More on the shelf than before, with nothing delivered, still reads as nothing used.
    const more = count('c2', '2026-12-05T12:00:00Z', line(5, 0));
    expect(costGlance(data({ counts: [more, first] }))).toMatchObject({ kind: 'nothing-used', value: 5 * 28 });
  });

  test('the glance follows what was open last', () => {
    const batched = { ...oldFashioned, batchPlans: [{ ...newPlan('p', []), containerMl: 1000, dilutionPct: 20 }] };
    expect(glanceFor(data({ counts: [first] }), 'spirits')).toMatchObject({ kind: 'cost', cost: { kind: 'shelf' } });
    expect(glanceFor(data({ counts: [first] }), 'inventory')).toMatchObject({ kind: 'cost' });
    // 2 oz of a $28 750 ml = $2.21 on a $14 drink: 15.8%.
    const c = glanceFor(data(), 'cocktails');
    expect(c).toMatchObject({ kind: 'cocktail', name: 'Old Fashioned', target: 0.2 });
    expect(c.kind === 'cocktail' && c.pct).toBeCloseTo(0.158, 3);
    const b = glanceFor(data({ cocktails: [batched] }), 'batches');
    expect(b).toMatchObject({ kind: 'batch', name: 'Old Fashioned', summary: '1 L bottle · 20% water' });
    expect(b.kind === 'batch' && b.drinks).toBeCloseTo(1000 / (2 * 29.5735 * 1.2), 3);
  });

  test('nothing open yet: the newest cocktail, or the cost once counted; an empty venue says so', () => {
    expect(glanceFor(data(), null)).toMatchObject({ kind: 'cocktail' });
    expect(glanceFor(data({ counts: [first] }), null)).toMatchObject({ kind: 'cost' });
    expect(glanceFor({ items: [], cocktails: [], counts: [] }, null)).toEqual({ kind: 'empty' });
    // Batches open, but none made yet: falls back rather than showing nothing.
    expect(glanceFor(data({ cocktails: [exampleOldFashioned()] }), 'batches')).toMatchObject({ kind: 'cost' });
  });

  test('labels and dates read the way people say them', () => {
    expect(areaOf('menu')).toBe('cost');
    expect(areaOf('batches')).toBe('batches');
    expect(areaOf(null)).toBeNull();
    expect(viewLabel('menu')).toBe('Menu check-up');
    const now = new Date('2026-12-05T15:00:00');
    expect(whenText('2026-12-05T09:00:00', now)).toBe('today');
    expect(whenText('2026-12-04T23:00:00', now)).toBe('yesterday');
    expect(whenText('2026-12-02T09:00:00', now)).toBe('3 days ago');
    expect(whenText('2026-11-20T09:00:00', now)).toBe('Nov 20');
    expect(whenText(null, now)).toBeNull();
  });

  test("each person's rows are grouped by venue", () => {
    const grouped = byVenue([{ venue_id: 'a', n: 1 }, { venue_id: 'b', n: 2 }, { venue_id: 'a', n: 3 }]);
    expect(grouped.get('a')?.map((r) => r.n)).toEqual([1, 3]);
    expect(grouped.get('b')?.map((r) => r.n)).toEqual([2]);
  });
});
