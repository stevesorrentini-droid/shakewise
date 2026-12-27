import { expect, test } from '@playwright/test';
import type { CountDraft } from '../../src/components/CountSheet';
import type { CountLine, InventoryCount } from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';
import { priceJumps, todayItems, type TodayInput } from '../../src/lib/today';
import type { UploadRecord } from '../../src/lib/upload-history';

// Today: what needs the bar this shift, most urgent first, each with where to go.

const now = new Date('2026-12-27T15:00:00Z');
const item = (id: string, name: string, par: number | null) => ({ id, name, category: 'spirit', format: 'bottle', par, cost: 30 }) as unknown as PriceItem;
const line = (itemId: string, name: string, full: number) => ({ itemId, name, category: 'spirit', format: 'bottle', full, partial: 0, cost: 30 }) as unknown as CountLine;
const count = (countedAt: string, lines: CountLine[]): InventoryCount => ({ id: 'c1', countedAt, note: '', lines, sales: [] });
const invoice = (id: string, createdAt: string, lines: [string, number][]) =>
  ({ id, kind: 'invoice', docDate: createdAt.slice(0, 10), invoiceDate: null, dateFrom: null, vendor: "Southern Glazer's", fileName: 'x.pdf', total: 0, quantity: 0, lines: lines.map(([name, price]) => ({ name, quantity: 1, price, amount: price })), createdAt, userId: null, source: 'upload' }) as unknown as UploadRecord;
const draft = (n: number): CountDraft => ({ date: '2026-12-26', note: '', entries: Object.fromEntries(Array.from({ length: n }, (_, i) => [`b${i}`, { full: '1' }])) }) as unknown as CountDraft;

const base: TodayInput = { now, items: [], counting: true, lastCount: null, draft: null, uploads: [] };

test.describe('Today', () => {
  test('with nothing yet, it suggests a first count; without Pro, no count reminders', () => {
    expect(todayItems(base).map((i) => [i.id, i.place])).toEqual([['count', 'inventory']]);
    expect(todayItems({ ...base, counting: false })).toEqual([]);
  });

  test('a half-done count first, then below par, price jump, count age', () => {
    const list = todayItems({
      ...base,
      items: [item('bt', 'Buffalo Trace', 3), item('cam', 'Campari', 1)],
      lastCount: count('2026-12-18T22:00:00Z', [line('bt', 'Buffalo Trace', 1), line('cam', 'Campari', 2)]),
      draft: draft(12),
      uploads: [invoice('a', '2026-12-10T12:00:00Z', [['Buffalo Trace', 28]]), invoice('b', '2026-12-24T12:00:00Z', [['Buffalo Trace', 31]])],
    });
    expect(list.map((i) => [i.id, i.tone, i.place])).toEqual([
      ['draft', 'urgent', 'inventory'],
      ['order', 'todo', 'inventory'],
      ['prices', 'info', 'menu'],
      ['count', 'info', 'inventory'],
    ]);
    expect(list[0].title).toBe('A count is half done: 12 items counted');
    expect(list[1].title).toBe('1 below par: Buffalo Trace');
    expect(list[1].detail).toContain('about $60.00 to order');
    expect(list[2].detail).toContain('$28.00 → $31.00 (+11%)');
    expect(list[3].title).toBe('Last count was 8 days ago');
  });

  test('price jumps: newest invoice in the last two weeks only, 3% or more', () => {
    const uploads = [invoice('a', '2026-12-01T12:00:00Z', [['Aperol', 25], ['Lime juice', 10]]), invoice('b', '2026-12-20T12:00:00Z', [['aperol', 27], ['Lime juice', 10.2]])];
    expect(priceJumps(uploads, now)).toEqual([{ name: 'aperol', was: 25, now: 27 }]);
    expect(priceJumps(uploads, new Date('2027-01-20T12:00:00Z'))).toEqual([]);
  });
});
