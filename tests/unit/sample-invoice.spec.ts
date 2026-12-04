import { test, expect } from '@playwright/test';
import { findMatch, toPriceItemInput } from '../../src/lib/invoice';
import { applyUpdates, priceRiseReport } from '../../src/lib/price-alerts';
import { validatePriceItem, type PriceItem } from '../../src/lib/price-list';
import { sampleFor, sampleSummaryText } from '../../src/lib/sample-invoice';

/** What saving the ticked sample lines would do, the same way the dialog works it out. */
function run(mode: 'invoice' | 'import') {
  const s = sampleFor(mode);
  let added = 0;
  const updated: PriceItem[] = [];
  for (const line of s.read.lines.filter((l) => l.include)) {
    const match = findMatch(line, s.before);
    const input = toPriceItemInput(line, match);
    expect(validatePriceItem(input), line.name).toBeNull();
    if (match) updated.push({ ...input, id: match.id });
    else added += 1;
  }
  const report = priceRiseReport(s.before, applyUpdates(s.before, updated), s.cocktails);
  return { s, added, updated, report };
}

test.describe('Sample invoice and bottle list', () => {
  test('the invoice sample updates the demo bar: two rises, one drop, two the same, one new bottle', () => {
    const { s, added, updated } = run('invoice');
    expect(added).toBe(1);
    expect(updated.map((u) => u.name).sort()).toEqual(['Buffalo Trace', 'Campari', 'Espolòn Blanco', 'Miller Lite', "Tito's Handmade Vodka"]);
    // The fee is shown but not ticked: it isn't a drink.
    expect(s.read.lines.find((l) => l.name === 'Fuel surcharge')?.include).toBe(false);
  });

  test('the price rises push two drinks over target and leave one on target', () => {
    const { report } = run('invoice');
    expect(report.rises.map((r) => r.name).sort()).toEqual(['Buffalo Trace', 'Campari']);
    expect(report.overTarget.map((a) => a.after.name).sort()).toEqual(['Negroni', 'Old Fashioned']);
    expect(report.overTarget.every((a) => a.newlyOver)).toBe(true);
    expect(report.overTarget.every((a) => a.after.suggested !== null)).toBe(true);
    expect(report.stillOnTarget).toBeGreaterThanOrEqual(1);
    expect(report.noMenuPrice).toBe(0);
  });

  test('the import sample reads a messy sheet into new bottles, with notes where it guessed', () => {
    const { s, added, updated } = run('import');
    expect(updated).toHaveLength(0);
    expect(added).toBe(9);
    expect(s.read.lines.every((l) => l.source)).toBe(true);
    expect(s.read.lines.filter((l) => l.note).map((l) => l.name)).toEqual(['Espolòn Blanco', 'House Cabernet']);
    expect(s.read.lines.find((l) => l.name === 'Straws (box)')?.include).toBe(false);
  });

  test('each try is a fresh copy, so edits never carry over', () => {
    const a = sampleFor('invoice');
    a.read.lines[0].cost = 1;
    a.before[0].cost = 1;
    const b = sampleFor('invoice');
    expect(b.read.lines[0].cost).toBe(33.5);
    expect(b.before[0].cost).not.toBe(1);
  });

  test('the result line says what saving would do and that nothing was kept', () => {
    expect(sampleSummaryText({ added: 1, updated: 5, failed: 0 })).toBe('1 new bottle and 5 price updates. This was a sample, so nothing was saved.');
    expect(sampleSummaryText({ added: 9, updated: 0, failed: 0 })).toBe('9 new bottles. This was a sample, so nothing was saved.');
    expect(sampleSummaryText({ added: 0, updated: 0, failed: 0 })).toBe('Nothing to save. This was a sample, so nothing was saved.');
  });
});
