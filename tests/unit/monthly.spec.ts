import { test, expect } from '@playwright/test';
import { countMonths, monthOf, monthSummary } from '../../src/lib/monthly';
import { cleanCountSheetDate } from '../../src/lib/count-import';
import type { InventoryCount } from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';

const items = [{ id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, menu_price: 9 }] as PriceItem[];
const c = (id: string, day: string, full: number, sold = 0, received = 0): InventoryCount => ({
  id,
  countedAt: new Date(`${day}T12:00:00`).toISOString(),
  note: '',
  lines: [{ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full, partial: 0, received }],
  sales: sold ? [{ key: 'item:bt', name: 'Buffalo Trace', sold }] : [],
});

test.describe('Beverage cost by the month', () => {
  test('a month adds up every count period that ends in it', () => {
    const counts = [c('d', '2026-12-10', 4, 15), c('a', '2026-10-31', 10), c('b', '2026-11-15', 8, 20), c('n', '2026-11-30', 5, 30)];
    expect(countMonths(counts)).toEqual(['2026-12', '2026-11', '2026-10']);
    const nov = monthSummary(counts, '2026-11', [], items);
    expect(nov.periods).toBe(2);
    expect(nov.used).toBeCloseTo(135);
    expect(nov.sales).toBeCloseTo(450);
    expect(nov.pct).toBeCloseTo(0.3);
    expect(nov.opening?.value).toBeCloseTo(270); // the Oct 31 count, where November's first period starts
    expect(nov.closing?.value).toBeCloseTo(135);
    expect(nov.counts.map((x) => x.id)).toEqual(['b', 'n']);
  });

  test('deliveries count as used when they went out: start + received − end', () => {
    const counts = [c('a', '2026-11-01', 5), c('b', '2026-11-08', 5, 30, 3)];
    expect(monthSummary(counts, '2026-11', [], items).used).toBeCloseTo(81); // 5 + 3 − 5 = 3 bottles
  });

  test('periods with no sales are left out of the % and counted, so nothing is overstated', () => {
    const counts = [c('a', '2026-11-01', 10), c('b', '2026-11-08', 8, 20), c('n', '2026-11-15', 6)];
    const nov = monthSummary(counts, '2026-11', [], items);
    expect(nov.used).toBeCloseTo(108);
    expect(nov.usedWithSales).toBeCloseTo(54);
    expect(nov.periodsWithoutSales).toBe(1);
    expect(nov.pct).toBeCloseTo(0.3);
  });

  test('the first count ever has no period: no %, but its stock value', () => {
    const one = monthSummary([c('a', '2026-12-01', 4)], '2026-12', [], items);
    expect(one.periods).toBe(0);
    expect(one.pct).toBeNull();
    expect(one.closing?.value).toBeCloseTo(108);
  });

  test('a count belongs to the month it was taken in', () => {
    expect(monthOf(new Date('2026-11-30T12:00:00').toISOString())).toBe('2026-11');
    expect(monthOf(new Date('2026-12-01T12:00:00').toISOString())).toBe('2026-12');
  });
});

test.describe('An uploaded count’s date', () => {
  const today = new Date('2026-12-14T15:00:00');
  test('a real past date is kept', () => {
    expect(cleanCountSheetDate({ date: '2026-11-30' }, today)).toBe('2026-11-30');
  });
  test('anything else is dropped, so the sheet asks', () => {
    for (const date of ['2026-12-31', '2026-02-30', '11/30/2026', '', 'yesterday', null, '1999-01-01']) {
      expect(cleanCountSheetDate({ date }, today)).toBe('');
    }
    expect(cleanCountSheetDate(null, today)).toBe('');
  });
});
