import { expect, test } from '@playwright/test';
import { kitchenCountValue, kitchenGlance, kitchensByVenue, kitchenSummary } from '../../src/lib/pass';

// The kitchen line on The Pass, from a venue's Searwise rows.

const A = 'venue-a';
const B = 'venue-b';

test('rows group by venue; dishes and sub-recipes are told apart; newest count first', () => {
  const k = kitchensByVenue(
    [{ venue_id: A }, { venue_id: A }, { venue_id: B }],
    [{ venue_id: A, kind: 'dish' }, { venue_id: A, kind: 'sub' }, { venue_id: A, kind: 'dish' }],
    [
      { venue_id: A, counted_at: '2026-11-23T22:00:00Z', lines: [] },
      { venue_id: A, counted_at: '2026-11-30T22:00:00Z', lines: [{ full: 1, loose: 0, packSize: 40, price: 100 }] },
    ],
  );
  expect(k.get(A)).toMatchObject({ ingredients: 2, dishes: 2, subs: 1 });
  expect(k.get(A)!.counts.map((c) => c.countedAt)).toEqual(['2026-11-30T22:00:00Z', '2026-11-23T22:00:00Z']);
  expect(k.get(B)).toEqual({ ingredients: 1, dishes: 0, subs: 0, counts: [] });
});

test('value on hand: full packs plus the open one, at the price on the day', () => {
  // 1 case + 8 lb of 40 lb at $129.60 = 1.2 × 129.60 = $155.52; 5 lb of 25 lb at $24.50 = $4.90.
  expect(
    kitchenCountValue([
      { full: 1, loose: 8, packSize: 40, price: 129.6 },
      { full: 0, loose: 5, packSize: 25, price: 24.5 },
    ]),
  ).toBeCloseTo(160.42, 6);
  // Anything malformed counts as nothing rather than NaN.
  expect(kitchenCountValue([{ full: 'two', loose: -3, packSize: 0, price: 10 }, {}])).toBe(0);
});

test('no kitchen, no line; the summary says what there is', () => {
  expect(kitchenGlance(undefined)).toBeNull();
  expect(kitchenGlance({ ingredients: 0, dishes: 0, subs: 0, counts: [] })).toBeNull();
  const g = kitchenGlance({ ingredients: 8, dishes: 0, subs: 0, counts: [] })!;
  expect(g.lastCount).toBeNull();
  expect(kitchenSummary(g)).toBe('8 ingredients priced');
  expect(kitchenSummary({ ingredients: 1, dishes: 1, subs: 0, lastCount: null })).toBe('1 dish');
  expect(kitchenSummary({ ingredients: 9, dishes: 12, subs: 3, lastCount: null })).toBe('12 dishes · 3 sub-recipes');
});
