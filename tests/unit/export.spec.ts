import { test, expect } from '@playwright/test';
import readExcelFile from 'read-excel-file/node';
import { col, groupByType, inventoryReport, menuReport } from '../../src/lib/export-report';
import { pdfCell, pdfText, sheetName, toExcel, toPdfBytes } from '../../src/lib/export-files';
import { lineFor, type InventoryCount } from '../../src/lib/inventory';
import { finish } from '../../src/lib/menu-check';
import type { PriceItem } from '../../src/lib/price-list';

const item = (o: Partial<PriceItem>): PriceItem => ({
  id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, units_per_case: null, ...o,
});
const items = [
  item({ par: 3 }),
  item({ id: 'ml', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28, par: null }),
];
const count = (id: string, at: string, counted: Record<string, [number, number, number?]>, sales: InventoryCount['sales'] = []): InventoryCount => ({
  id,
  countedAt: at,
  note: id === 'now' ? 'Sunday close' : '',
  lines: items.map((i) => ({ ...lineFor(i), full: counted[i.id]?.[0] ?? 0, partial: counted[i.id]?.[1] ?? 0, received: counted[i.id]?.[2] ?? 0 })),
  sales,
});
const before = count('before', '2026-11-24T17:00:00.000Z', { bt: [3, 0], ml: [3, 0] });
const now = count('now', '2026-12-01T17:00:00.000Z', { bt: [1, 0.4, 1], ml: [2, 6] }, [{ key: 'item:bt', name: 'Buffalo Trace', sold: 25 }]);

const sheets = async (blob: Blob) => readExcelFile(Buffer.from(await blob.arrayBuffer()));
const pdfString = (bytes: ArrayBuffer) => Buffer.from(bytes).toString('latin1');

test.describe('Inventory export', () => {
  test('one report with everything from the screen: count, value, order list, usage, variance, drinks sold', () => {
    const r = inventoryReport(now, before, items, []);
    expect(r.fileName).toBe('shakewise-inventory-2026-12-01');
    expect(r.sections.map((s) => s.title)).toEqual(['Count', 'Value by category', 'Order list', 'Usage and variance', 'Drinks sold']);
    expect(r.summary).toContainEqual(['On hand', '$100.80']); // 1.4 × 27 + 2.25 × 28
    expect(r.summary).toContainEqual(['Note', 'Sunday close']);
    expect(r.summary).toContainEqual(['Order list', '1 items, about $54.00']);
    const order = r.sections[2];
    expect(order.rows).toEqual([['Buffalo Trace', 1.4, 3, 2, 'bottles', 54]]);
    const gaps = r.sections[3];
    // Buffalo Trace: 3 + 1 − 1.4 = 2.6 used, 25 × 1.5 oz explains 1.4787 → gap 1.1213 × $27
    // Each line also has its $: used 2.6 × $27 = $70.20, sales explain 1.4787 × $27 = $39.92.
    expect(gaps.rows[0]).toEqual(['Buffalo Trace', 3, 1, 1.4, 2.6, 1.4787, 1.1213, 'bottle', 70.2, 39.92, 30.28, expect.closeTo(0.7583, 3)]);
    expect(gaps.total?.[0]).toBe('Total');
    expect(typeof gaps.total?.[8]).toBe('number'); // Used $ total
    expect(typeof gaps.total?.[9]).toBe('number'); // Sales explain $ total
    expect((gaps.rows[1] as unknown[]).slice(0, 5)).toEqual(['Miller Lite', 3, 0, 2.25, 0.75]);
  });

  test('drinks sold carry their $: sold × menu price, with a total', () => {
    const priced = [item({ par: 3, menu_price: 12 }), items[1]];
    const r = inventoryReport(now, before, priced, []);
    const sold = r.sections.find((x) => x.title === 'Drinks sold')!;
    expect(sold.rows).toEqual([['Buffalo Trace', 25, 12, 300]]);
    expect(sold.total).toEqual(['Total', 25, null, 300]);
    expect(r.summary).toContainEqual(['Sales', '$300.00']);
    // With no menu price the $ is left blank and the note says why.
    const unpriced = inventoryReport(now, before, items, []).sections.find((x) => x.title === 'Drinks sold')!;
    expect(unpriced.rows).toEqual([['Buffalo Trace', 25, null, null]]);
    expect(unpriced.note).toContain('no sell or menu price');
  });

  test('a long count PDF: every page adds up on its own (page total + running total), the last page has the total', () => {
    const many: PriceItem[] = Array.from({ length: 90 }, (_, i) => item({ id: `b${i}`, name: `Bottle ${String(i).padStart(2, '0')}`, type: `Type ${i % 3}`, cost: 10 }));
    const c: InventoryCount = { id: 'c', countedAt: '2026-12-01T17:00:00.000Z', note: '', sales: [], lines: many.map((i) => ({ ...lineFor(i), full: 1 })) };
    const pdf = pdfString(toPdfBytes(inventoryReport(c, null, many, [])));
    const pageTotals = pdf.match(/\(Page total\)/g) ?? [];
    expect(pageTotals.length).toBeGreaterThan(1);
    expect(pdf).toContain('(Running total)');
    expect(pdf).toContain('($900.00)'); // 90 bottles × $10 on the last page's Total
    // One table on its own: the last page's foot is the Total (the whole report's), not a running total.
    const one = pdfString(
      toPdfBytes({
        title: 'T',
        subtitle: '',
        fileName: 't',
        summary: [],
        sections: [
          {
            title: 'Lines',
            columns: [col('Item', 'text'), col('Each', 'money'), col('Total $', 'money')],
            rows: Array.from({ length: 80 }, (_, i) => [`Item ${i}`, 7, 10]),
            total: ['Total', null, 800],
          },
        ],
      }),
    );
    expect(one.lastIndexOf('(Total)')).toBeGreaterThan(one.lastIndexOf('(Running total)'));
    expect(one).toContain('($800.00)');
    expect(one).not.toContain('($560.00)'); // "Each" is a price, never added up
    // A short count fits one page: just the Total, no page totals.
    expect(pdfString(toPdfBytes(inventoryReport(now, before, items, [])))).not.toContain('Page total');
  });

  test('a first count has no usage or variance sections', () => {
    const r = inventoryReport(now, null, items, []);
    expect(r.sections.map((s) => s.title)).toEqual(['Count', 'Value by category', 'Order list']);
    expect(r.summary.map(([k]) => k)).not.toContain('Unaccounted');
  });

  test('the Excel file: a Summary sheet, then one sheet per section, numbers kept as numbers', async () => {
    const book = await sheets(await toExcel(inventoryReport(now, before, items, [])));
    expect(book.map((s) => s.sheet)).toEqual(['Summary', 'Count', 'Value by category', 'Order list', 'Usage and variance', 'Drinks sold']);
    const summary = book[0].data;
    expect(summary[0][0]).toBe('Shakewise · Inventory');
    expect(summary).toContainEqual(['On hand', '$100.80']);

    const countSheet = book[1].data;
    expect(countSheet[0]).toEqual(['Bottle', 'Category', 'Type', 'Size', 'Full', 'Open / loose', 'On hand', 'Unit', 'Cost each', 'Value', 'Par', 'Received']);
    // Each type gets a heading row, then its bottles.
    expect(countSheet[1][0]).toBe('Spirits · Bourbon');
    expect(countSheet[2]).toEqual(['Buffalo Trace', 'Spirits', 'Bourbon', '750 ml', 1, 0.4, 1.4, 'bottle', 27, 37.8, 3, 1]);
    // …and ends with its own $ total.
    expect(countSheet[3]).toEqual(['Spirits · Bourbon total', null, null, null, null, null, null, null, null, 37.8, null, null]);
    expect(countSheet[4][0]).toBe('Beer · Lager');
    expect(countSheet[5]).toEqual(['Miller Lite', 'Beer', 'Lager', '24 × 355 ml', 2, 6, 2.25, 'case', 28, 63, null, null]);
    expect(countSheet[6]).toEqual(['Beer · Lager total', null, null, null, null, null, null, null, null, 63, null, null]);
    expect(countSheet[7]).toEqual(['Total', null, null, null, null, null, null, null, null, 100.8, null, null]);

    const variance = book[4].data;
    expect(String(variance[0][0])).toContain('Since Tue, Nov 24, 2026');
    expect(variance[2][0]).toBe('Buffalo Trace');
    expect(typeof variance[2][8]).toBe('number'); // Gap $ is a real number for sums and sorting
  });

  test('the PDF file: a real PDF with every section and the numbers as shown on screen', () => {
    const pdf = pdfString(toPdfBytes(inventoryReport(now, before, items, [])));
    expect(pdf.startsWith('%PDF-')).toBe(true);
    for (const text of ['Inventory', 'Order list', 'Usage and variance', 'Drinks sold', 'Buffalo Trace', '$100.80', '$54.00', 'Page 1 of']) {
      expect(pdf, text).toContain(text);
    }
  });
});

test.describe('The count, grouped by type', () => {
  const bottle = (name: string, category: string, type: string) => ({ name, category, type });
  const shelf = [
    bottle('Tito’s', 'spirit', 'Vodka'),
    bottle('Modelo', 'beer', 'Lager'),
    bottle('Woodford Reserve', 'spirit', 'Bourbon'),
    bottle('Mystery bottle', 'spirit', ''),
    bottle('Absolut', 'spirit', 'vodka'), // same type, other capitals
    bottle('Buffalo Trace', 'spirit', 'Bourbon'),
    bottle('Meiomi', 'wine', 'Red'),
    bottle('Campari', 'spirit', 'Amaro'),
    bottle('angel’s envy', 'spirit', 'Bourbon'), // A to Z ignores capitals
  ];

  test('categories in bar order, types A to Z (no type last), bottles A to Z within each type', () => {
    expect(groupByType(shelf).map((g) => [g.heading, g.lines.map((l) => l.name)])).toEqual([
      ['Spirits · Amaro', ['Campari']],
      ['Spirits · Bourbon', ['angel’s envy', 'Buffalo Trace', 'Woodford Reserve']],
      ['Spirits · Vodka', ['Absolut', 'Tito’s']],
      ['Spirits · No type', ['Mystery bottle']],
      ['Wine · Red', ['Meiomi']],
      ['Beer · Lager', ['Modelo']],
    ]);
  });

  test('the Excel Count sheet and the PDF both show the groups', async () => {
    const shelfItems: PriceItem[] = shelf.map((b, i) =>
      item({ id: `i${i}`, name: b.name, category: b.category as PriceItem['category'], type: b.type, format: 'bottle' }),
    );
    const c: InventoryCount = { id: 'c', countedAt: '2026-12-01T17:00:00.000Z', note: '', sales: [], lines: shelfItems.map((i) => ({ ...lineFor(i), full: 1 })) };
    const report = inventoryReport(c, null, shelfItems, []);
    const rows = (await sheets(await toExcel(report)))[1].data.map((r) => r[0]);
    expect(rows).toEqual([
      'Bottle',
      'Spirits · Amaro', 'Campari', 'Spirits · Amaro total',
      'Spirits · Bourbon', 'angel’s envy', 'Buffalo Trace', 'Woodford Reserve', 'Spirits · Bourbon total',
      'Spirits · Vodka', 'Absolut', 'Tito’s', 'Spirits · Vodka total',
      'Spirits · No type', 'Mystery bottle', 'Spirits · No type total',
      'Wine · Red', 'Meiomi', 'Wine · Red total',
      'Beer · Lager', 'Modelo', 'Beer · Lager total',
      'Total',
    ]);
    const pdf = pdfString(toPdfBytes(report));
    expect(pdf).toMatch(/\(Spirits .{1,4} Bourbon\)/); // the heading row (the · is stored in the PDF's own encoding)
  });
});

test.describe('Menu export', () => {
  const lines = [
    finish({ key: 'a', source: 'cocktail', id: 'a', kind: 'cocktail', name: 'Old Fashioned', detail: 'Bourbon, bitters', cost: 2.84, menuPrice: 14, target: 0.2 }),
    finish({ key: 'b', source: 'price_list', id: 'b', kind: 'beer', name: 'Lager', detail: '16 oz pour', cost: 1.23, menuPrice: null, target: 0.2 }),
  ];

  test('every drink with its cost %, status and fix, laid out like a menu: each list with its own total', () => {
    const r = menuReport(lines, new Date('2026-12-02T15:00:00Z'));
    expect(r.fileName).toBe('shakewise-menu-2026-12-02');
    expect(r.summary).toContainEqual(['Over target', '1 of 1 priced']);
    expect(r.sections.map((s) => s.title)).toEqual(['Signature cocktails', 'Beer list']);
    expect(r.sections[0].rows[0]).toEqual(['Old Fashioned', 'Cocktail', 'Bourbon, bitters', 2.84, 14, expect.closeTo(0.2029, 3), 0.2, 'Over target', 14.25, 0.25]);
    expect(r.sections[1].rows[0]).toEqual(['Lager', 'Beer', '16 oz pour', 1.23, null, null, 0.2, 'Needs a menu price', 6.25, null]);
    // Each total adds up what repricing gains per round on that list.
    expect(r.sections[0].total).toEqual(['Total', '1 drink', null, null, null, null, null, '1 over target', null, 0.25]);
    expect(r.sections[1].total).toEqual(['Total', '1 drink', null, null, null, null, null, '0 over target', null, 0]);
  });

  test('one list on its own: its name in the title and the file', () => {
    const r = menuReport([lines[1]], new Date('2026-12-02T15:00:00Z'), '', 'beer');
    expect(r.title).toBe('Menu check-up · Beer list');
    expect(r.fileName).toBe('shakewise-menu-beer-2026-12-02');
    expect(r.sections.map((s) => s.title)).toEqual(['Beer list']);
    expect(menuReport([], new Date('2026-12-02T15:00:00Z'), '', 'na').sections[0]).toMatchObject({ title: 'N/A', rows: [] });
  });

  test('Excel and PDF both carry it', async () => {
    const r = menuReport(lines, new Date('2026-12-02T15:00:00Z'));
    const book = await sheets(await toExcel(r));
    expect(book.map((s) => s.sheet)).toEqual(['Summary', 'Signature cocktails', 'Beer list']);
    expect(book[1].data[2]).toEqual(['Old Fashioned', 'Cocktail', 'Bourbon, bitters', 2.84, 14, expect.closeTo(0.2029, 3), 0.2, 'Over target', 14.25, 0.25]);
    const pdf = pdfString(toPdfBytes(r));
    expect(pdf).toContain('Old Fashioned');
    expect(pdf).toContain('$14.25');
  });
});

test.describe('Making text safe for each format', () => {
  test('PDF fonts: dashes, quotes and × become plain marks; emoji are dropped instead of printing junk', () => {
    expect(pdfText('🍋 Lemon Drop')).toBe('Lemon Drop');
    expect(pdfText('Hendrick’s − 24 × 355 ml')).toBe("Hendrick's - 24 x 355 ml");
    expect(pdfText('Añejo café')).toBe('Añejo café'); // accented letters are fine
  });

  test('PDF cells: money, percents and units read like the screen', () => {
    expect(pdfCell(1234.5, 'money')).toBe('$1,234.50');
    expect(pdfCell(-2.64, 'money')).toBe('-$2.64');
    expect(pdfCell(0.2029, 'percent')).toBe('20.3%');
    expect(pdfCell(1.4787, 'units')).toBe('1.48');
    expect(pdfCell(null, 'money')).toBe('');
  });

  test('Excel sheet names: 31 characters, no forbidden marks, never twice', () => {
    const taken = new Set<string>();
    expect(sheetName('Usage and variance', taken)).toBe('Usage and variance');
    expect(sheetName('A/B: tests? [x]', taken)).toBe('A B  tests   x');
    expect(sheetName('x'.repeat(40), taken)).toHaveLength(31);
    expect(sheetName('usage and variance', taken)).toBe('usage and variance 2');
  });
});
