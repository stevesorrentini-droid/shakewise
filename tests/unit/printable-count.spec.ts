import { expect, test } from '@playwright/test';
import type { BatchCountLine } from '../../src/lib/inventory';
import type { PriceItem } from '../../src/lib/price-list';
import { printableCount, printableCountPdfBytes, printableFileName } from '../../src/lib/printable-count';

// A blank count sheet to print: grouped like the count screen, A to Z, no costs, Par as a reminder.

const item = (id: string, name: string, category: PriceItem['category'], type: string, format: PriceItem['format'], size_ml: number, extra: Partial<PriceItem> = {}): PriceItem => ({
  id,
  name,
  category,
  type,
  format,
  size_ml,
  units_per_case: format === 'case' ? 24 : null,
  cost: 25,
  ...extra,
});
const items = [
  item('t', "Tito's Handmade Vodka", 'spirit', 'Vodka', 'bottle', 1000, { par: 6 }),
  item('b', 'Buffalo Trace', 'spirit', 'Bourbon', 'bottle', 750, { par: 0 }),
  item('ml', 'Miller Lite', 'beer', 'Lager', 'case', 355),
  item('y', 'Yuengling', 'beer', 'Lager', 'keg', 58673.84),
  item('w', 'Whispering Angel', 'wine', 'Rosé', 'bottle', 750, { par: 12 }),
];
const batch: BatchCountLine = { key: 'recipe:1', name: 'House Margarita', detail: 'Makes 1 L', yieldMl: 1000, cost: 9.5, full: 0, partial: 0, parts: [] };

test.describe('Printable count sheet', () => {
  test('sections in count-screen order, A to Z, with the batches last and empty sections left off', () => {
    const sheet = printableCount(items, [batch], 'Legacy Hotel');
    expect(sheet.venue).toBe('Legacy Hotel');
    expect(sheet.sections.map((s) => s.heading)).toEqual(['Spirits', 'Wine', 'Beer', 'Batches']);
    expect(sheet.sections[0].rows.map((r) => r.name)).toEqual(['Buffalo Trace', "Tito's Handmade Vodka"]);
    expect(sheet.rows).toBe(6);
  });

  test('each row: name, type and size, how the open one is written, and par only when set', () => {
    const [spirits, , beer, batches] = printableCount(items, [batch]).sections;
    expect(spirits.rows[0]).toEqual({ name: 'Buffalo Trace', detail: 'Bourbon · 750 ml', open: 'tenths', par: '' });
    expect(spirits.rows[1]).toMatchObject({ detail: 'Vodka · 1000 ml', par: '6' });
    expect(beer.rows).toEqual([
      { name: 'Miller Lite', detail: 'Lager · case of 24 x 355 ml', open: 'loose', par: '' },
      { name: 'Yuengling', detail: 'Lager · keg', open: 'tenths', par: '' },
    ]);
    expect(batches.rows).toEqual([{ name: 'House Margarita', detail: 'Makes 1 L', open: 'tenths', par: '' }]);
  });

  test('the PDF has every bottle and the blanks to fill in, and no costs', () => {
    const pdf = Buffer.from(printableCountPdfBytes(printableCount(items, [batch], 'Legacy Hotel'), new Date('2026-12-23T12:00:00'))).toString('latin1');
    expect(pdf.startsWith('%PDF')).toBe(true);
    for (const text of ['Legacy Hotel count', 'Buffalo Trace', 'Miller Lite', 'House Margarita', 'Counted by', 'Notes', 'Page 1 of 1']) expect(pdf).toContain(`(${text}`);
    expect(pdf).not.toContain('$25');
    expect(pdf).not.toContain('9.50');
  });

  test('a long price list runs onto more pages, numbered', () => {
    const many = Array.from({ length: 60 }, (_, i) => item(`s${i}`, `Rum ${String(i + 1).padStart(2, '0')}`, 'spirit', 'Rum', 'bottle', 750));
    const pdf = Buffer.from(printableCountPdfBytes(printableCount(many, [], 'Bar'))).toString('latin1');
    expect(pdf).toContain('(Rum 60');
    // About 20 bottles a page.
    expect(pdf.match(/\(Page \d+ of \d+\)/g)).toEqual(['(Page 1 of 4)', '(Page 2 of 4)', '(Page 3 of 4)', '(Page 4 of 4)']);
  });

  test('file name: the venue and the day', () => {
    expect(printableFileName(printableCount([], [], 'Legacy Hotel'), new Date(2026, 11, 23))).toBe('legacy-hotel-count-sheet-2026-12-23');
    expect(printableFileName(printableCount([], []), new Date(2026, 0, 5))).toBe('count-sheet-2026-01-05');
  });
});
