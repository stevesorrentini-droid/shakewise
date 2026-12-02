import { test, expect } from '@playwright/test';
import { batchCosts, cleanBatch, costPerMl, linkedRow, yieldMl } from '../../src/lib/batches';
import { blankBatch, blankCocktail, exampleOldFashioned, fromCocktailRow, ingredient, toCocktailRow, withoutExample, type SavedCocktail } from '../../src/lib/cocktails';
import { expectedUsage } from '../../src/lib/inventory';
import { cocktailLine } from '../../src/lib/menu-check';
import { priceRiseReport } from '../../src/lib/price-alerts';
import type { PriceItem } from '../../src/lib/price-list';
import { specCard } from '../../src/lib/spec-sheet';

const bourbon = (cost = 27): PriceItem => ({
  id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost, units_per_case: null, menu_price: null, pour_oz: null,
});
const items = (cost = 27) => new Map([['bt', bourbon(cost)]]);

/** 16 oz of sugar from a $4, 32 oz bag, plus water: $2.00 a batch, makes 1 L. */
const syrup = (): SavedCocktail => ({
  ...blankBatch(),
  id: 'syrup',
  name: 'Demerara syrup',
  rows: [ingredient('Demerara sugar', '16', 'oz', '4', '32', 'oz'), ingredient('Water', '16', 'oz', '0', '1', 'L')],
  batch: { yieldAmount: '1', yieldUnit: 'L' },
});

/** A whole bottle of Buffalo Trace and $1 of brown butter, makes 700 ml. */
const infusion = (): SavedCocktail => ({
  ...blankBatch(),
  id: 'fatwash',
  name: 'Brown butter bourbon',
  rows: [{ ...ingredient('Buffalo Trace', '750', 'ml', '27', '750', 'ml'), priceItemId: 'bt' }, ingredient('Brown butter', '2', 'oz', '1', '2', 'oz')],
  batch: { yieldAmount: '700', yieldUnit: 'ml' },
});

/** 2 oz of the infusion and 0.25 oz of syrup, at $14. */
const oldFashioned = (): SavedCocktail => ({
  ...exampleOldFashioned(),
  id: 'of',
  name: 'Brown Butter Old Fashioned',
  rows: [
    { ...ingredient('Brown butter bourbon', '2', 'oz', '', '', 'ml'), batchId: 'fatwash' },
    { ...ingredient('Demerara syrup', '0.25', 'oz', '', '', 'ml'), batchId: 'syrup' },
  ],
  sellPrice: '14',
  targetPct: '20',
});

test.describe('House-made ingredients and batches', () => {
  test('yields in ml, litres, ounces and quarts', () => {
    expect(yieldMl({ yieldAmount: '1', yieldUnit: 'L' })).toBe(1000);
    expect(yieldMl({ yieldAmount: '700', yieldUnit: 'ml' })).toBe(700);
    expect(yieldMl({ yieldAmount: '32', yieldUnit: 'oz' })).toBeCloseTo(946.35, 1);
    expect(yieldMl({ yieldAmount: '1', yieldUnit: 'qt' })).toBeCloseTo(946.35, 1);
    expect(yieldMl({ yieldAmount: '', yieldUnit: 'L' })).toBeNull();
    expect(yieldMl({ yieldAmount: '0', yieldUnit: 'L' })).toBeNull();
    expect(yieldMl(undefined)).toBeNull();
  });

  test('a batch costs what goes in it, and follows the price list', () => {
    const costs = batchCosts([syrup(), infusion(), oldFashioned()], items());
    expect(costs.get('syrup')).toEqual({ id: 'syrup', name: 'Demerara syrup', cost: 2, yieldMl: 1000 });
    expect(costs.get('fatwash')?.cost).toBeCloseTo(28, 6);
    expect(costs.has('of')).toBe(false); // a cocktail isn't a batch
    expect(costPerMl(costs.get('syrup'))).toBeCloseTo(0.002, 6);
    // Bourbon goes up: so does the infusion.
    expect(batchCosts([infusion()], items(30)).get('fatwash')?.cost).toBeCloseTo(31, 6);
  });

  test('a cocktail made with house-made ingredients is costed through them', () => {
    const list = [syrup(), infusion(), oldFashioned()];
    const line = cocktailLine(oldFashioned(), items(), batchCosts(list, items()));
    // 2 oz of a $28, 700 ml infusion = $2.37; 0.25 oz of a $2, 1 L syrup = $0.01.
    expect(line.cost).toBeCloseTo((28 / 700) * 59.147 + (2 / 1000) * 7.393, 2);
    expect(line.status).toBe('on');
  });

  test('a batch with an ingredient missing its price has no cost, and neither does a drink using it', () => {
    const incomplete = { ...syrup(), rows: [ingredient('Demerara sugar', '16', 'oz', '', '32', 'oz')] };
    const batches = batchCosts([incomplete], items());
    expect(batches.get('syrup')?.cost).toBeNull();
    expect(linkedRow(oldFashioned().rows[1], items(), batches).price).toBe('');
    expect(cocktailLine(oldFashioned(), items(), batches).cost).toBeNull();
  });

  test('a house-made recipe never costs another one, so costs can\'t loop', () => {
    const a: SavedCocktail = { ...syrup(), id: 'a', rows: [{ ...ingredient('B', '1', 'oz', '', '', 'ml'), batchId: 'b' }] };
    const b: SavedCocktail = { ...syrup(), id: 'b', rows: [{ ...ingredient('A', '1', 'oz', '', '', 'ml'), batchId: 'a' }] };
    const costs = batchCosts([a, b], items());
    expect(costs.get('a')?.cost).toBeNull();
    expect(costs.get('b')?.cost).toBeNull();
  });

  test('inventory: selling the drink uses its share of each bottle in the batch', () => {
    // 10 sold × 2 oz of a 700 ml infusion made from one 750 ml bottle: 591.5 ml × 750/700 = 633.7 ml = 0.845 bottles.
    const usage = expectedUsage([{ key: 'cocktail:of', name: 'OF', sold: 10 }], [syrup(), infusion(), oldFashioned()], [bourbon()]);
    expect(usage.get('bt')).toBeCloseTo((10 * 59.147 * (750 / 700)) / 750, 3);
  });

  test('price-rise alerts follow a bottle through the batch to the drink', () => {
    const list = [syrup(), infusion(), { ...oldFashioned(), sellPrice: '12.50' }];
    const report = priceRiseReport([bourbon(27)], [bourbon(31)], list);
    expect(report.overTarget.map((a) => [a.after.name, a.causes])).toEqual([['Brown Butter Old Fashioned', ['Brown butter bourbon']]]);
    // Batches are made, not sold: they're never a line of their own.
    expect(report.overTarget.some((a) => a.after.id === 'fatwash')).toBe(false);
  });

  test('a syrup alone doesn\'t replace the example cocktail; a cocktail of your own does', () => {
    const example = exampleOldFashioned();
    const s = syrup();
    expect(withoutExample([example, s])).toEqual([example, s]);
    expect(withoutExample([example, s, oldFashioned()]).map((c) => c.id)).toEqual(['syrup', 'of']);
  });

  test('saved to the account and back: a house-made recipe keeps its yield; a cocktail has none', () => {
    const s = syrup();
    expect(toCocktailRow(s).batch).toEqual({ yieldAmount: '1', yieldUnit: 'L' });
    expect(fromCocktailRow(toCocktailRow(s)).batch).toEqual({ yieldAmount: '1', yieldUnit: 'L' });
    expect(toCocktailRow(blankCocktail()).batch).toBeNull();
    expect(fromCocktailRow(toCocktailRow(blankCocktail())).batch).toBeUndefined();
  });

  test('stored yields are never trusted', () => {
    expect(cleanBatch(null)).toBeUndefined();
    expect(cleanBatch([1])).toBeUndefined();
    expect(cleanBatch({ yieldAmount: 5, yieldUnit: 'gallon' })).toEqual({ yieldAmount: '', yieldUnit: 'L' });
  });

  test('its spec sheet is a prep sheet: how much it makes, then the steps', () => {
    const card = specCard({ ...syrup(), spec: { glass: 'Rocks', ice: '', method: '', garnish: '', steps: 'Dissolve\nCool' } });
    expect(card.details).toEqual([['Makes', '1 L']]);
    expect(card.ingredients).toEqual(['16 oz Demerara sugar', '16 oz Water']);
    expect(card.steps).toEqual(['Dissolve', 'Cool']);
  });
});
