import { test, expect } from '@playwright/test';
import { DEMO_ITEMS, readDemoCount } from '../../src/lib/inventory-demo';

/** The Inventory demo reads a spoken count in the browser, against its example bottles. */
const counts = (text: string) => readDemoCount(text).map((l) => [l.itemId, l.full, l.partial]);

test.describe('Demo count by voice', () => {
  test('the way a bartender says it', () => {
    expect(counts("Tito's three and a half. Campari two. Buffalo Trace one point four.")).toEqual([
      ['demo-titos', 3, 0.5],
      ['demo-campari', 2, 0],
      ['demo-buffalo-trace', 1, 0.4],
    ]);
  });

  test('speech-to-text with no punctuation, digits and decimals', () => {
    expect(counts('titos 3.5 campari 2 bt 1 makers 1.7')).toEqual([
      ['demo-titos', 3, 0.5],
      ['demo-campari', 2, 0],
      ['demo-buffalo-trace', 1, 0],
      ['demo-makers', 1, 0.7],
    ]);
  });

  test('quarters, tenths and empties', () => {
    expect(counts("Hendrick's seven tenths. Aperol one and a quarter. Espolon two and three quarters. Grey Goose empty.")).toEqual([
      ['demo-hendricks', 0, 0.7],
      ['demo-aperol', 1, 0.3],
      ['demo-espolon', 2, 0.8],
      ['demo-grey-goose', 0, 0],
    ]);
  });

  test('a keg in tenths and a case in loose cans', () => {
    expect(counts('Modelo keg point six. Miller Lite two cases and six.')).toEqual([
      ['demo-modelo', 0, 0.6],
      ['demo-miller', 2, 6],
    ]);
  });

  test('"grey goose" is one bottle, not a goose; a bottle said twice is two lines', () => {
    expect(counts('grey goose two. titos two in the well. titos three in back')).toEqual([
      ['demo-grey-goose', 2, 0],
      ['demo-titos', 2, 0],
      ['demo-titos', 3, 0],
    ]);
  });

  test('nothing it knows: nothing heard', () => {
    expect(readDemoCount('um okay let me see')).toEqual([]);
    expect(readDemoCount('')).toEqual([]);
  });

  test('the demo bar has one of each thing a bar counts', () => {
    expect(new Set(DEMO_ITEMS.map((i) => i.format))).toEqual(new Set(['bottle', 'keg', 'case']));
    expect(new Set(DEMO_ITEMS.map((i) => i.category))).toEqual(new Set(['spirit', 'wine', 'beer']));
  });
});
