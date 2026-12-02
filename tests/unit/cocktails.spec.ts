import { test, expect } from '@playwright/test';
import {
  addBottleToRows,
  blankCocktail,
  exampleOldFashioned,
  fillFromBottle,
  fromCocktailRow,
  ingredient,
  isUntouchedExample,
  newId,
  toCocktailRow,
  withoutExample,
  cleanSpec,
} from '../../src/lib/cocktails';
import { hasExamplePrice } from '../../src/lib/sample-bottles';

test.describe('Cocktail sync: builder <-> database', () => {
  test('a cocktail survives the round trip unchanged', () => {
    const original = exampleOldFashioned();
    expect(fromCocktailRow(toCocktailRow(original))).toEqual(original);
  });

  test('the staff spec survives the round trip; cocktails saved before specs get an empty one', () => {
    const c = { ...blankCocktail(), spec: { glass: 'Coupe', ice: 'Up (no ice)', method: 'Shaken', garnish: 'Lime wheel', steps: 'Shake\nDouble strain' } };
    expect(fromCocktailRow(toCocktailRow(c)).spec).toEqual(c.spec);
    const { spec: _old, ...beforeSpecs } = toCocktailRow(c);
    void _old;
    expect(fromCocktailRow(beforeSpecs).spec).toEqual({ glass: '', ice: '', method: '', garnish: '', steps: '' });
  });

  test('a stored spec is never trusted: wrong types become empty, long text is cut', () => {
    expect(cleanSpec(['not', 'an', 'object'])).toEqual(cleanSpec({}));
    expect(cleanSpec({ glass: 42, ice: null, method: { x: 1 }, garnish: 'Mint', steps: 'x'.repeat(5000) })).toEqual({
      glass: '',
      ice: '',
      method: '',
      garnish: 'Mint',
      steps: 'x'.repeat(1500),
    });
  });

  test('a spec added to the example makes it yours (it stays next to your cocktails)', () => {
    const ex = exampleOldFashioned();
    expect(isUntouchedExample(ex)).toBe(true);
    expect(isUntouchedExample({ ...ex, spec: { ...cleanSpec(ex.spec), garnish: 'Lemon peel' } })).toBe(false);
  });

  test('a blank sell price is stored as empty, not zero', () => {
    const row = toCocktailRow({ ...exampleOldFashioned(), sellPrice: '' });
    expect(row.sell_price).toBeNull();
    expect(fromCocktailRow(row).sellPrice).toBe('');
  });

  test('"$14" is stored as 14', () => {
    expect(toCocktailRow({ ...exampleOldFashioned(), sellPrice: '$14' }).sell_price).toBe(14);
  });

  test('nonsense or out-of-range numbers are stored as empty instead of failing the save', () => {
    const row = toCocktailRow({ ...exampleOldFashioned(), sellPrice: 'abc', targetPct: '150' });
    expect(row.sell_price).toBeNull();
    expect(row.target_pct).toBeNull();
  });

  test('very long names are cut to 120 characters', () => {
    expect(toCocktailRow({ ...exampleOldFashioned(), name: 'x'.repeat(200) }).name).toHaveLength(120);
  });

  test('new ids are UUIDs, which the database requires', () => {
    expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

test.describe('Adding bottles to a cocktail', () => {
  const bourbon = { name: 'Buffalo Trace', category: 'spirit', cost: 28, sizeMl: 750 };

  test('a bottle fills a blank row with 1.5 oz of a spirit and the bottle price', () => {
    const row = fillFromBottle(ingredient('', '', 'oz', '', '750', 'ml'), bourbon);
    expect(row).toMatchObject({ name: 'Buffalo Trace', quantity: '1.5', unit: 'oz', price: '28', size: '750', buyUnit: 'ml' });
    expect(row.priceItemId).toBeUndefined();
  });

  test('an amount already typed is kept, and non-spirits default to 1 oz', () => {
    expect(fillFromBottle(ingredient('', '2', 'oz', '', '', 'ml'), bourbon).quantity).toBe('2');
    expect(fillFromBottle(ingredient('', '', 'oz', '', '', 'ml'), { ...bourbon, category: 'wine' }).quantity).toBe('1');
  });

  test('a dash or each amount switches to oz, since a bottle is poured', () => {
    expect(fillFromBottle(ingredient('', '', 'dash', '', '', 'dash'), bourbon).unit).toBe('oz');
  });

  test('your own bottle stays linked to the price list', () => {
    expect(fillFromBottle(ingredient('', '', 'oz', '', '', 'ml'), { ...bourbon, priceItemId: 'row-1' }).priceItemId).toBe(
      'row-1',
    );
  });

  test('"+ Add" fills the blank row a new cocktail starts with, then adds new rows', () => {
    const start = blankCocktail().rows;
    const once = addBottleToRows(start, bourbon);
    expect(once).toHaveLength(1);
    expect(once[0].name).toBe('Buffalo Trace');
    const twice = addBottleToRows(once, { ...bourbon, name: 'Tanqueray' });
    expect(twice.map((r) => r.name)).toEqual(['Buffalo Trace', 'Tanqueray']);
  });

  test('example prices are recognized until you type your own', () => {
    const row = fillFromBottle(ingredient('', '', 'oz', '', '', 'ml'), bourbon);
    expect(hasExamplePrice(row)).toBe(true);
    expect(hasExamplePrice({ ...row, price: '26.5' })).toBe(false);
    expect(hasExamplePrice({ ...row, priceItemId: 'row-1' })).toBe(false);
  });
});

test.describe('Saving pasted numbers and padded names', () => {
  test('"$13" and "20%" save as numbers; "12,50" saves as empty, not $1,250', () => {
    const base = { ...exampleOldFashioned(), name: '  Margarita  ' };
    expect(toCocktailRow({ ...base, sellPrice: '$13', targetPct: '20%' })).toMatchObject({ name: 'Margarita', sell_price: 13, target_pct: 20 });
    expect(toCocktailRow({ ...base, sellPrice: '12,50' }).sell_price).toBeNull();
    expect(toCocktailRow({ ...base, sellPrice: '$1,250' }).sell_price).toBe(1250);
  });
});


test.describe('The example cocktail steps aside once you have your own', () => {
  test('the example is recognised as it came, even after a trip through the account', () => {
    const example = exampleOldFashioned();
    expect(isUntouchedExample(example)).toBe(true);
    // The account stores numbers ("20" may come back as "20"); ids differ every time.
    expect(isUntouchedExample(fromCocktailRow(toCocktailRow(example)))).toBe(true);
    expect(isUntouchedExample({ ...exampleOldFashioned(), sellPrice: '14.00' })).toBe(true);
  });

  test('any change makes it yours: a price, the name, the menu price, a linked bottle, an extra row', () => {
    const ex = exampleOldFashioned();
    expect(isUntouchedExample({ ...ex, rows: ex.rows.map((r, i) => (i === 0 ? { ...r, price: '26.50' } : r)) })).toBe(false);
    expect(isUntouchedExample({ ...ex, name: 'Old Fashioned' })).toBe(false);
    expect(isUntouchedExample({ ...ex, sellPrice: '15' })).toBe(false);
    expect(isUntouchedExample({ ...ex, rows: ex.rows.map((r, i) => (i === 0 ? { ...r, priceItemId: 'bt' } : r)) })).toBe(false);
    expect(isUntouchedExample({ ...ex, rows: [...ex.rows, ingredient('Soda', '1', 'oz', '1', '1', 'L')] })).toBe(false);
  });

  test('the list drops the untouched example only when something else is left', () => {
    const example = exampleOldFashioned();
    const mine = { ...blankCocktail(), name: 'House Negroni' };
    expect(withoutExample([example])).toEqual([example]);
    expect(withoutExample([example, mine])).toEqual([mine]);
    const edited = { ...exampleOldFashioned(), sellPrice: '15' };
    expect(withoutExample([edited, mine])).toEqual([edited, mine]);
  });
});
