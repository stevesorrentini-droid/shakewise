import { test, expect } from '@playwright/test';
import { amountLabel, cleanVoiceRead, itemsForPrompt, normalize, voiceTotals, type VoiceItem } from '../../src/lib/voice-count';

/** Count by voice: what the AI heard becomes full bottles plus the open one, matched to the list. */
const items: VoiceItem[] = [
  { id: 'tito', name: "Tito's Handmade Vodka", type: 'Vodka', format: 'bottle', sizeMl: 1000, unitsPerCase: null },
  { id: 'camp', name: 'Campari', type: 'Liqueur', format: 'bottle', sizeMl: 750, unitsPerCase: null },
  { id: 'mod', name: 'Modelo Especial', type: 'Lager', format: 'keg', sizeMl: 58673.84, unitsPerCase: null },
  { id: 'ml', name: 'Miller Lite', type: 'Lager', format: 'case', sizeMl: 355, unitsPerCase: 24 },
];
const bottle = items[0];
const keg = items[2];
const cs = items[3];

test.describe('Counting by voice', () => {
  test('"three and a half" is 3 full and the open one at 0.5', () => {
    expect(normalize(bottle, 3, 0.5)).toEqual({ full: 3, partial: 0.5 });
    expect(normalize(bottle, 3.5, 0)).toEqual({ full: 3, partial: 0.5 }); // the AI put it all in "full"
  });

  test('the open one rounds to the nearest tenth, and a whole bottle moves to full', () => {
    expect(normalize(bottle, 1, 0.25)).toEqual({ full: 1, partial: 0.3 });
    expect(normalize(bottle, 1, 0.04)).toEqual({ full: 1, partial: 0 });
    expect(normalize(bottle, 1, 1.4)).toEqual({ full: 2, partial: 0.4 });
    expect(normalize(keg, 0, 0.6)).toEqual({ full: 0, partial: 0.6 });
  });

  test('cases count loose cans, and 24 loose make a case', () => {
    expect(normalize(cs, 2, 6)).toEqual({ full: 2, partial: 6 });
    expect(normalize(cs, 1, 30)).toEqual({ full: 2, partial: 6 });
    expect(normalize(cs, 2.5, 0)).toEqual({ full: 2, partial: 12 });
  });

  test('nonsense amounts become zero, never negative', () => {
    expect(normalize(bottle, -2, -0.5)).toEqual({ full: 0, partial: 0 });
    expect(normalize(bottle, Number.NaN, Number.NaN)).toEqual({ full: 0, partial: 0 });
  });

  test("the AI's reply is checked: unknown bottles are left unmatched, empty lines dropped", () => {
    const lines = cleanVoiceRead(
      {
        lines: [
          { heard: 'titos three and a half', match: 'tito', full: 3, open: 0.5, note: '' },
          { heard: 'grey goose two', match: 'made-up-id', full: 2, open: 0, note: '' },
          { heard: '', match: 'camp', full: 1, open: 0, note: '' },
          { heard: 'miller lite two cases and six', match: 'ml', full: 2, open: 6, note: '' },
        ],
      },
      items,
    );
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ itemId: 'tito', full: 3, partial: 0.5 });
    expect(lines[1]).toMatchObject({ itemId: null, heard: 'grey goose two' });
    expect(lines[2]).toMatchObject({ itemId: 'ml', full: 2, partial: 6 });
    expect(cleanVoiceRead(null, items)).toEqual([]);
  });

  test('a bottle counted in two places is added up', () => {
    const lines = cleanVoiceRead(
      {
        lines: [
          { heard: 'titos two in the well', match: 'tito', full: 2, open: 0.6, note: '' },
          { heard: 'campari one', match: 'camp', full: 1, open: 0, note: '' },
          { heard: 'titos three in back', match: 'tito', full: 3, open: 0.6, note: '' },
        ],
      },
      items,
    );
    expect(voiceTotals(lines, items)).toEqual([
      { itemId: 'tito', full: 6, partial: 0.2, times: 2 },
      { itemId: 'camp', full: 1, partial: 0, times: 1 },
    ]);
  });

  test('amounts read the way a bartender says them', () => {
    expect(amountLabel(bottle, 3, 0.5)).toBe('3 bottles + .5 open');
    expect(amountLabel(bottle, 1, 0)).toBe('1 bottle');
    expect(amountLabel(keg, 0, 0.6)).toBe('.6 open');
    expect(amountLabel(cs, 2, 6)).toBe('2 cases + 6 loose');
    expect(amountLabel(bottle, 0, 0)).toBe('none');
  });

  test('the price list goes to the AI with how each bottle is counted', () => {
    const text = itemsForPrompt(items);
    expect(text).toContain("tito | Tito's Handmade Vodka | Vodka | 1 L bottle | full + tenths of the open one");
    expect(text).toContain('ml | Miller Lite | Lager | case of 24 × 355 ml | cases + loose units');
  });
});
