import { test, expect } from '@playwright/test';
import { exampleOldFashioned, ingredient, type SavedCocktail } from '../../src/lib/cocktails';
import type { PriceItem } from '../../src/lib/price-list';
import { cocktailLine, linesOn, listOf, priceItemLine, sortLines, summarize, type MenuLine } from '../../src/lib/menu-check';
import { fromCocktailRow, toCocktailRow } from '../../src/lib/cocktails';
import { toItem } from '../../src/lib/price-list';

const HALF_BARREL_ML = 58673.84; // 15.5 gal

function item(overrides: Partial<PriceItem>): PriceItem {
  return {
    id: 'i1',
    name: 'Buffalo Trace',
    category: 'spirit',
    type: 'Bourbon',
    format: 'bottle',
    size_ml: 750,
    cost: 26.5,
    units_per_case: null,
    menu_price: null,
    pour_oz: null,
    ...overrides,
  };
}

test.describe('Menu check-up: cocktails', () => {
  test('the example Old Fashioned is $2.84 at $14 = 20.3%, just over a 20% target', () => {
    const line = cocktailLine(exampleOldFashioned());
    expect(line.cost).toBeCloseTo(2.84, 2);
    expect(line.pct).toBeCloseTo(0.2028, 3);
    expect(line.status).toBe('over');
    expect(line.suggested).toBe(14.25);
    expect(line.gain).toBeCloseTo(0.25, 6);
  });

  test('a cocktail without a sell price still shows its cost and suggested price', () => {
    const c: SavedCocktail = { ...exampleOldFashioned(), sellPrice: '' };
    const line = cocktailLine(c);
    expect(line.status).toBe('no_price');
    expect(line.suggested).toBe(14.25);
  });

  test('a cocktail with an unfinished ingredient has no cost yet', () => {
    const c: SavedCocktail = { ...exampleOldFashioned(), rows: [ingredient('Lime juice', '0.75', 'oz', '', '', 'oz')] };
    expect(cocktailLine(c).status).toBe('no_cost');
  });

  test('a linked bottle uses the price list price, not the typed one', () => {
    const base = exampleOldFashioned();
    const linked = { ...base.rows[0], priceItemId: 'i1', price: '999' };
    const line = cocktailLine({ ...base, rows: [linked] }, new Map([['i1', item({ cost: 28 })]]));
    // 2 oz at $28 per 750 ml
    expect(line.cost).toBeCloseTo(2.2086, 3);
  });
});

test.describe('Menu check-up: saved bottles', () => {
  test('spirit: 1.5 oz pour of a $26.50 bottle at $9 is 17.4%, on target', () => {
    const line = priceItemLine(item({ menu_price: 9 }));
    expect(line.cost).toBeCloseTo(1.5674, 3);
    expect(line.pct).toBeCloseTo(0.1742, 3);
    expect(line.status).toBe('on');
    expect(line.detail).toBe('Bourbon · 1.5 oz pour');
  });

  test('wine: 5 oz glass of a $40 bottle at $12 is 65.7%; $26.50 hits 30%', () => {
    const line = priceItemLine(item({ category: 'wine', type: 'Red', cost: 40, menu_price: 12 }));
    expect(line.pct).toBeCloseTo(0.6572, 3);
    expect(line.status).toBe('over');
    expect(line.suggested).toBe(26.5);
    expect(line.gain).toBeCloseTo(14.5, 6);
    expect(line.detail).toBe('Red · 5 oz glass');
  });

  test('a saved pour size replaces the usual one', () => {
    const line = priceItemLine(item({ category: 'wine', cost: 40, pour_oz: 6, menu_price: 14 }));
    expect(line.cost).toBeCloseTo(9.4635, 3);
    expect(line.detail).toContain('6 oz glass');
  });

  test('draft beer: 16 oz from a $180 half barrel at $7 is 20.7%, on a 25% target', () => {
    const line = priceItemLine(
      item({ category: 'beer', type: 'IPA', format: 'keg', size_ml: HALF_BARREL_ML, cost: 180, menu_price: 7 }),
    );
    expect(line.cost).toBeCloseTo(1.4516, 3);
    expect(line.pct).toBeCloseTo(0.2074, 3);
    expect(line.status).toBe('on');
  });

  test('canned beer is costed per can: $30 for 24 at $5 is exactly 25%, on target', () => {
    const line = priceItemLine(
      item({ category: 'beer', type: 'Lager', format: 'case', size_ml: 355, cost: 30, units_per_case: 24, menu_price: 5 }),
    );
    expect(line.cost).toBe(1.25);
    expect(line.pct).toBe(0.25);
    expect(line.status).toBe('on');
    expect(line.detail).toBe('Lager · per can or bottle');
  });

  test('a bottle without a menu price needs one', () => {
    expect(priceItemLine(item({})).status).toBe('no_price');
  });
});

test.describe('Menu check-up: ordering and totals', () => {
  const lines: MenuLine[] = [
    priceItemLine(item({ id: 'a', name: 'Spirit on target', menu_price: 9 })),
    priceItemLine(item({ id: 'b', name: 'No price' })),
    priceItemLine(item({ id: 'c', name: 'Wine way over', category: 'wine', cost: 40, menu_price: 12 })),
    cocktailLine(exampleOldFashioned()),
  ];

  test('worst first: over target by cost %, then on target, then missing prices', () => {
    expect(sortLines(lines).map((l) => l.name)).toEqual([
      'Wine way over',
      'Old Fashioned (example)',
      'Spirit on target',
      'No price',
    ]);
  });

  test('summary counts, overall cost % and the gain from repricing', () => {
    const s = summarize(lines);
    expect(s).toMatchObject({ total: 4, checked: 3, over: 2, needsPrice: 1 });
    // (1.5674 + 7.8863 + 2.8366) / (9 + 12 + 14)
    expect(s.overallPct).toBeCloseTo(0.3512, 3);
    // $14.50 on the wine + $0.25 on the Old Fashioned
    expect(s.gainPerRound).toBeCloseTo(14.75, 6);
  });

  test('an empty menu has nothing to summarize', () => {
    expect(summarize([])).toMatchObject({ total: 0, checked: 0, overallPct: null, gainPerRound: 0 });
  });
});

test.describe('Menu check-up: exactly at target (the boundary)', () => {
  // A drink AT its target cost % is on target, not over. Floating-point sums like
  // 1.1 + 1.2 + 0.3 = 2.6000000000000005 must not tip it over (2.6 / 13 = 20%).
  const atTarget: SavedCocktail = {
    id: 'edge',
    name: 'Exactly 20%',
    sellPrice: '13',
    targetPct: '20',
    rows: [
      ingredient('A', '1', 'each', '1.3', '1', 'each'),
      ingredient('B', '1', 'each', '1.1', '1', 'each'),
      ingredient('C', '1', 'each', '0.2', '1', 'each'),
    ],
  };

  test('a cocktail whose cost is exactly 20% of its price is on target', () => {
    const line = cocktailLine(atTarget);
    expect(line.cost).toBe(2.6000000000000005); // a float hair over $2.60, so 20.000000000000004%
    expect(line.status).toBe('on');
    expect(line.gain).toBeNull();
    expect(line.suggested).toBe(13); // already the right price
  });

  test('one cent over the target price point is over', () => {
    const line = cocktailLine({ ...atTarget, sellPrice: '12.99' });
    expect(line.status).toBe('over');
    expect(line.suggested).toBe(13);
  });

  test('0%, 100%+, 0.5% and blank targets fall back to the 20% default, and say so', () => {
    for (const bad of ['0', '150', '100', '0.5', '99.5', '-5', 'abc', '']) {
      const line = cocktailLine({ ...atTarget, targetPct: bad });
      expect(line.target, bad).toBe(0.2);
      expect(line.targetDefaulted, bad).toBe(true);
    }
  });

  test("1%, 99%, 18.5% and '20%' are the cocktail's own target", () => {
    for (const [text, target] of [['1', 0.01], ['99', 0.99], ['18.5', 0.185], ['20%', 0.2]] as const) {
      const line = cocktailLine({ ...atTarget, targetPct: text });
      expect(line.target, text).toBeCloseTo(target, 10);
      expect(line.targetDefaulted, text).toBe(false);
    }
  });
});

test.describe('Menu check-up reads prices the same way the Cocktails tab does', () => {
  test('a cocktail typed with "$28.00" and "$13" is checked, not "missing a cost"', () => {
    const c: SavedCocktail = {
      id: 'p',
      name: 'Pasted',
      sellPrice: '$13',
      targetPct: '20',
      rows: [ingredient('Whiskey', '2', 'oz', '$28.00', '750', 'ml')],
    };
    const line = cocktailLine(c);
    expect(line.status).toBe('on'); // $2.21 at $13 = 17.0%, the same as the Cocktails tab shows
    expect(line.pct).toBeCloseTo(0.1699, 3);
    expect(line.cost).toBeCloseTo(2.2086, 3);
    expect(line.menuPrice).toBe(13);
  });
});


test.describe('Menu lists: full menu, signature cocktails, wine, beer and N/A', () => {
  const cocktail = (id: string, menuSection?: SavedCocktail['menuSection']): SavedCocktail => ({ ...exampleOldFashioned(), id, name: id, ...(menuSection ? { menuSection } : {}) });
  const lines = [
    cocktailLine(cocktail('House Old Fashioned')),
    cocktailLine(cocktail('Classic Daiquiri', 'classic')),
    cocktailLine(cocktail('Garden Spritz', 'na')),
    priceItemLine(item({ id: 'bt' })),
    priceItemLine(item({ id: 'meiomi', name: 'Meiomi', category: 'wine', type: 'Red' })),
    priceItemLine(item({ id: 'sake', name: 'Dassai 45', category: 'sake', type: 'Junmai Daiginjo' })),
    priceItemLine(item({ id: 'modelo', name: 'Modelo', category: 'beer', type: 'Lager', format: 'keg', size_ml: HALF_BARREL_ML })),
    priceItemLine(item({ id: 'athletic', name: 'Athletic Run Wild', category: 'beer', type: 'N/A IPA', format: 'case', size_ml: 355, units_per_case: 24, non_alcoholic: true })),
  ];
  const names = (list: Parameters<typeof linesOn>[1]) => linesOn(lines, list).map((l) => l.name);

  test('the full menu is everything', () => {
    expect(names('full')).toHaveLength(8);
  });

  test('cocktails are signature unless moved; a full-menu-only one is on no other list', () => {
    expect(names('signature')).toEqual(['House Old Fashioned']);
    expect(listOf(lines[1])).toBeUndefined();
  });

  test('wine and sake are the wine list; beer is the beer list; spirits by the pour are on the full menu only', () => {
    expect(names('wine')).toEqual(['Meiomi', 'Dassai 45']);
    expect(names('beer')).toEqual(['Modelo']);
    expect(listOf(lines[3])).toBeUndefined();
  });

  test('N/A is mocktails and anything marked non-alcoholic, which leaves the beer or wine list', () => {
    expect(names('na')).toEqual(['Garden Spritz', 'Athletic Run Wild']);
  });

  test('saved with the cocktail and the bottle, and read back', () => {
    expect(toCocktailRow(cocktail('x', 'na')).menu_section).toBe('na');
    expect(toCocktailRow(cocktail('x')).menu_section).toBeNull();
    expect(fromCocktailRow({ ...toCocktailRow(cocktail('x', 'classic')) }).menuSection).toBe('classic');
    expect(fromCocktailRow({ ...toCocktailRow(cocktail('x')), menu_section: 'dessert' as never }).menuSection).toBeUndefined();
    expect(toItem({ id: 'a', name: 'A', category: 'beer', size_ml: 355, cost: 1, non_alcoholic: true }).non_alcoholic).toBe(true);
    expect('non_alcoholic' in toItem({ id: 'a', name: 'A', category: 'beer', size_ml: 355, cost: 1 })).toBe(false);
  });
});
