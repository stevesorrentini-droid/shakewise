import { test, expect } from '@playwright/test';
import { receivedAtFor, withInvoiced } from '../../src/lib/deliveries';
import { lineFor, type InventoryCount } from '../../src/lib/inventory';
import { activeMonths, dayOfIso, monthRange, monthSummary, periodSummary, purchasesIn, rangeLabel, wasteIn } from '../../src/lib/monthly';
import type { PriceItem } from '../../src/lib/price-list';

/** Everything goes by the date it happened (count, invoice, sales, waste), however late it was entered. */

const bt: PriceItem = { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 30, units_per_case: null, menu_price: 10 };
const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();
const count = (id: string, at: string, full: number, received = 0, sold = 0, createdAt?: string): InventoryCount => ({
  id,
  countedAt: at,
  note: '',
  lines: [{ ...lineFor(bt), full, partial: 0, received }],
  sales: sold ? [{ key: 'item:bt', name: 'Buffalo Trace', sold }] : [],
  ...(createdAt ? { savedAt: createdAt } : {}),
});

test.describe('Received goes by the invoice date', () => {
  test('midday on the date printed on it; now when there is none, or it is ahead', () => {
    const now = new Date(2026, 11, 15, 9);
    expect(receivedAtFor('2026-11-28', now)).toBe(new Date(2026, 10, 28, 12).toISOString());
    expect(receivedAtFor('', now)).toBe(now.toISOString());
    expect(receivedAtFor('2026-12-15', now)).toBe(now.toISOString()); // today, before midday
  });

  test('a count date changed: amounts from invoices follow it, amounts typed by hand stay', () => {
    const entries = {
      bt: { full: '2', partial: 0, received: '12', invoiced: 12 }, // filled from invoices
      ml: { full: '', partial: 0, received: '3' }, // typed by hand
      cam: { full: '', partial: 0, received: '4', invoiced: 4 }, // from invoices, none for the new dates
    };
    expect(withInvoiced(entries, { bt: 6, tito: 2 })).toEqual({
      bt: { full: '2', partial: 0, received: '6', invoiced: 6 },
      ml: { full: '', partial: 0, received: '3' },
      tito: { full: '', partial: 0, received: '2', invoiced: 2 },
    });
  });
});

test.describe('Any dates, by when things happened', () => {
  // Counted Nov 1 (5 bottles), Nov 15 (3, 2 received, 40 sold), Dec 1 (2, 20 sold) — the Nov 15 one entered Dec 10.
  const counts = [
    count('a', noon(2026, 11, 1), 5),
    count('b', noon(2026, 11, 15), 3, 2, 40, '2026-12-10T15:00:00.000Z'),
    count('c', noon(2026, 12, 1), 2, 0, 20),
  ];

  test('a month: the periods ending in it, its opening and closing stock', () => {
    const nov = monthSummary(counts, '2026-11', [], [bt]);
    expect(nov.range).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(nov.periods).toBe(1); // Nov 1 → Nov 15
    expect(nov.used).toBe(120); // 5 + 2 − 3 = 4 bottles × $30
    expect(nov.sales).toBe(400); // 40 × $10
    expect(nov.pct).toBeCloseTo(0.3, 6);
    expect(nov.closing?.value).toBe(90); // 3 bottles on Nov 15, entered weeks later: still November
  });

  test('picked dates across months: Nov 10 – Dec 5 takes both periods ending in it', () => {
    const r = periodSummary(counts, { from: '2026-11-10', to: '2026-12-05' }, [], [bt]);
    expect(r.periods).toBe(2);
    expect(r.used).toBe(150); // 120 + (3 − 2) × 30
    expect(r.sales).toBe(600);
    expect(r.opening?.at).toBe(counts[0].countedAt); // the count before the first in range
    expect(r.closing?.at).toBe(counts[2].countedAt);
  });

  test('dates with no count in them: stock as last counted before them', () => {
    const r = periodSummary(counts, { from: '2026-12-05', to: '2026-12-12' }, [], [bt]);
    expect(r.counts).toHaveLength(0);
    expect(r.periods).toBe(0);
    expect(r.closing?.at).toBe(counts[2].countedAt);
    expect(r.opening?.at).toBe(counts[2].countedAt);
  });

  test('purchases by the invoice date; waste by the day it happened', () => {
    const range = { from: '2026-11-10', to: '2026-11-30' };
    const uploads = [
      { kind: 'invoice', docDate: '2026-11-12', total: 300 },
      { kind: 'invoice', docDate: '2026-12-02', total: 999 }, // scanned in Nov? dated Dec: not in it
      { kind: 'sales', docDate: '2026-11-20', total: 400 },
    ];
    expect(purchasesIn(uploads, range)).toEqual({ total: 300, invoices: 1 });
    const waste = [
      { loggedAt: noon(2026, 11, 20), amount: 1, unitCost: 27.75 },
      { loggedAt: noon(2026, 11, 5), amount: 1, unitCost: 30 },
    ];
    expect(wasteIn(waste, range)).toEqual({ total: 27.75, entries: 1 });
  });

  test('months with anything in them, newest first', () => {
    expect(activeMonths(counts, [{ docDate: '2026-10-28' }], [{ loggedAt: noon(2027, 1, 3) }])).toEqual(['2027-01', '2026-12', '2026-11', '2026-10']);
  });

  test('labels and days', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(rangeLabel({ from: '2026-11-10', to: '2026-12-05' })).toBe('Nov 10 – Dec 5, 2026');
    expect(rangeLabel({ from: '2026-12-29', to: '2027-01-04' })).toBe('Dec 29, 2026 – Jan 4, 2027');
    expect(dayOfIso(noon(2026, 11, 15))).toBe('2026-11-15');
  });
});
