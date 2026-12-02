import { test, expect } from '@playwright/test';
import { cleanDrinks, cleanSalesRead, drinksForPrompt, soldByDrink, MAX_DRINKS } from '../../src/lib/sales-report';

const DRINKS = cleanDrinks([
  { key: 'cocktail:of', name: 'Old Fashioned', detail: 'Cocktail' },
  { key: 'item:bt', name: 'Buffalo Trace', detail: 'Spirits on its own' },
]);

test.describe('POS sales reports', () => {
  test('drinks sent to the AI: only proper keys, each once, and a limit', () => {
    expect(
      cleanDrinks([
        { key: 'cocktail:of', name: 'Old Fashioned', detail: 'Cocktail' },
        { key: 'cocktail:of', name: 'Duplicate', detail: '' },
        { key: 'item:bt', name: '  Buffalo   Trace ', detail: 'Spirits on its own' },
        { key: 'drop table', name: 'x' },
        { key: 'item:', name: 'no id' },
        { key: 'item:nm', name: '' },
        'nonsense',
      ]),
    ).toEqual(DRINKS);
    expect(cleanDrinks({ not: 'a list' })).toEqual([]);
    expect(cleanDrinks(Array.from({ length: 700 }, (_, i) => ({ key: `item:i${i}`, name: `Bottle ${i}` })))).toHaveLength(MAX_DRINKS);
  });

  test('the drink list the AI matches against, one per line', () => {
    expect(drinksForPrompt(DRINKS)).toBe('cocktail:of | Old Fashioned | Cocktail\nitem:bt | Buffalo Trace | Spirits on its own');
  });

  test('a match must be one of your drinks; anything the AI invents is left unmatched', () => {
    const lines = cleanSalesRead(
      {
        lines: [
          { name: 'OLD FASH', sold: 42, match: 'cocktail:of', note: '' },
          { name: 'BT neat', sold: '7', match: 'item:bt', note: '' },
          { name: 'House Margarita', sold: 18, match: 'cocktail:made-up', note: 'not on the list' },
        ],
      },
      DRINKS,
    );
    expect(lines.map((l) => [l.name, l.sold, l.match])).toEqual([
      ['OLD FASH', 42, 'cocktail:of'],
      ['BT neat', 7, 'item:bt'],
      ['House Margarita', 18, null],
    ]);
    expect(lines[2].note).toBe('not on the list');
  });

  test('voids, zero, fractions of a drink, dollars-sized nonsense and nameless lines are dropped or rounded', () => {
    const lines = cleanSalesRead(
      {
        lines: [
          { name: 'Void', sold: -2, match: '', note: '' },
          { name: 'Nothing', sold: 0, match: '', note: '' },
          { name: 'Half', sold: 2.6, match: 'item:bt', note: '' },
          { name: '', sold: 5, match: '', note: '' },
          { name: 'Huge', sold: 5e9, match: '', note: '' },
          { name: 'Words', sold: 'lots', match: '', note: '' },
        ],
      },
      DRINKS,
    );
    expect(lines.map((l) => [l.name, l.sold])).toEqual([['Half', 3]]);
    expect(cleanSalesRead(null, DRINKS)).toEqual([]);
    expect(cleanSalesRead({ lines: 'x' }, DRINKS)).toEqual([]);
  });

  test('the same drink on several report lines is added up; unmatched lines are skipped', () => {
    expect(
      soldByDrink([
        { match: 'cocktail:of', sold: 30 },
        { match: 'cocktail:of', sold: 12 }, // "Old Fashioned" and "OF - happy hour"
        { match: 'item:bt', sold: 7 },
        { match: null, sold: 99 },
        { match: 'item:bt', sold: 0 },
      ]),
    ).toEqual({ 'cocktail:of': 42, 'item:bt': 7 });
  });
});
