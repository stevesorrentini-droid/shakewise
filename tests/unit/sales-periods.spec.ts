import { test, expect } from '@playwright/test';
import { periodForReport, reportLabel, salesFromSold, salesPeriods } from '../../src/lib/sales-periods';
import type { InventoryCount } from '../../src/lib/inventory';

const c = (id: string, day: string, sold = 0): InventoryCount => ({
  id,
  countedAt: new Date(`${day}T12:00:00`).toISOString(),
  note: '',
  lines: [],
  sales: sold ? [{ key: 'item:bt', name: 'Buffalo Trace', sold }] : [],
});
const counts = [c('d1', '2026-12-10', 15), c('oct', '2026-10-31'), c('n1', '2026-11-15'), c('n2', '2026-11-30')];

test.describe('Which count a sales report belongs on', () => {
  test('periods run count to count, newest first, with what each has', () => {
    expect(salesPeriods(counts).map((p) => [p.countId, p.drinks])).toEqual([['d1', 1], ['n2', 0], ['n1', 0]]);
  });

  test('a report goes on the count that closes its dates', () => {
    const periods = salesPeriods(counts);
    expect(periodForReport(periods, '2026-11-15', '2026-11-30')?.countId).toBe('n2');
    expect(periodForReport(periods, '2026-11-01', '2026-11-15')?.countId).toBe('n1');
    expect(periodForReport(periods, '2026-11-30', '2026-12-10')?.countId).toBe('d1');
  });

  test('a day or two either way still matches (counted the morning after, report starting the day after)', () => {
    const periods = salesPeriods(counts);
    expect(periodForReport(periods, '2026-11-16', '2026-11-29')?.countId).toBe('n2');
    expect(periodForReport(periods, '2026-12-01', '2026-12-11')?.countId).toBe('d1');
  });

  test('dates far from any period, or no dates, match nothing', () => {
    const periods = salesPeriods(counts);
    expect(periodForReport(periods, '2026-08-01', '2026-08-31')).toBeNull();
    expect(periodForReport(periods, '', '')).toBeNull();
    expect(periodForReport([], '2026-11-15', '2026-11-30')).toBeNull();
  });

  test('labels and sales lines', () => {
    expect(reportLabel('2026-11-15', '2026-11-30')).toBe('Nov 15 to Nov 30');
    expect(reportLabel('2026-11-15', '2026-11-15')).toBe('Nov 15');
    const drinks = [{ key: 'item:bt', name: 'Buffalo Trace', detail: '' }];
    expect(salesFromSold({ 'item:bt': 30, 'item:gone': 4, 'item:x': 0 }, drinks)).toEqual([{ key: 'item:bt', name: 'Buffalo Trace', sold: 30 }]);
  });
});
