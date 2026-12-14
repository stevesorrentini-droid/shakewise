import { test, expect } from '@playwright/test';
import { splitIntoParts } from '../../src/lib/bottle-import';
import { countSheetLabel, mergeCountReads } from '../../src/lib/count-import';

test.describe('uploading a long count', () => {
  test('a 400-bottle count is split into parts that each keep the headings', () => {
    const rows = Array.from({ length: 400 }, (_, i) => `Bottle ${i + 1},750ml,${(i % 5) + 0.5}`);
    const text = ['## Sheet: Count', 'Item,Size,Quantity', ...rows].join('\n');
    const { parts, skippedRows } = splitIntoParts(text);
    expect(skippedRows).toBe(0);
    expect(parts.length).toBe(5);
    for (const part of parts) expect(part).toContain('Item,Size,Quantity');
    const counted = parts.flatMap((p) => p.split('\n').filter((l) => l.startsWith('Bottle ')));
    expect(counted).toHaveLength(400);
  });

  test('every part’s lines are kept, in order, with the first date read', () => {
    const merged = mergeCountReads([
      { date: '', lines: [{ heard: 'A' }, { heard: 'B' }] },
      { date: '2026-12-12', lines: [{ heard: 'C' }] },
      { date: '2026-12-01', lines: [{ heard: 'D' }] },
      null,
    ]);
    expect(merged.date).toBe('2026-12-12');
    expect(merged.lines.map((l) => (l as { heard: string }).heard)).toEqual(['A', 'B', 'C', 'D']);
  });
});

test.describe('bottle names on the upload review list', () => {
  test('a whole spreadsheet row shows as the bottle, not the row', () => {
    expect(countSheetLabel("Tito's Handmade Vodka,1L,2.5")).toBe("Tito's Handmade Vodka · 1L");
    expect(countSheetLabel('Main bar,Buffalo Trace,750ml,1,0.6')).toBe('Main bar · Buffalo Trace · 750ml');
    expect(countSheetLabel('Casamigos Blanco Tequila,750ml,,.7')).toBe('Casamigos Blanco Tequila · 750ml');
  });

  test('vintages, quoted commas and plain names are kept', () => {
    expect(countSheetLabel('Caymus Cabernet,2019,750ml,3')).toBe('Caymus Cabernet · 2019 · 750ml');
    expect(countSheetLabel('"Château Margaux, Pavillon Rouge",750ml,2')).toBe('Château Margaux, Pavillon Rouge · 750ml');
    expect(countSheetLabel('Titos 1L')).toBe('Titos 1L');
    expect(countSheetLabel('  BUFFALO TRACE 750 - 3.5 ')).toBe('BUFFALO TRACE 750 - 3.5');
  });
});
