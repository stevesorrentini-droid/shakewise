import { test, expect } from '@playwright/test';
import { ingredient, type SavedCocktail } from '../../src/lib/cocktails';
import { applyUpdates, priceRiseReport } from '../../src/lib/price-alerts';
import type { PriceItem } from '../../src/lib/price-list';

const bottle = (o: Partial<PriceItem>): PriceItem => ({
  id: 'bt',
  name: 'Buffalo Trace',
  category: 'spirit',
  type: 'Bourbon',
  format: 'bottle',
  size_ml: 750,
  cost: 26.5,
  units_per_case: null,
  menu_price: null,
  pour_oz: null,
  ...o,
});

/** A cocktail with 2 oz of a price-list bottle, sold at $11 against a 20% target. */
function cocktail(id: string, name: string, priceItemId: string | undefined, sellPrice = '11'): SavedCocktail {
  const row = { ...ingredient('Buffalo Trace', '2', 'oz', '26.5', '750', 'ml'), ...(priceItemId ? { priceItemId } : {}) };
  return { id, name, rows: [row], sellPrice, targetPct: '20' };
}

test.describe('Price-rise alerts', () => {
  test('a rise that pushes a cocktail over target is reported with the price that fixes it', () => {
    const before = [bottle({})];
    const after = applyUpdates(before, [bottle({ cost: 28.25 })]);
    const report = priceRiseReport(before, after, [cocktail('of', 'Old Fashioned', 'bt')]);

    expect(report.rises).toEqual([{ id: 'bt', name: 'Buffalo Trace', before: 26.5, after: 28.25 }]);
    expect(report.overTarget).toHaveLength(1);
    const [alert] = report.overTarget;
    // 2 oz of a $26.50 bottle is $2.09: 19.0% of $11. At $28.25 it's $2.23: 20.3%.
    expect(alert.before.status).toBe('on');
    expect(alert.after.status).toBe('over');
    expect(alert.newlyOver).toBe(true);
    expect(alert.after.pct).toBeCloseTo(0.2026, 3);
    expect(alert.after.suggested).toBe(11.25);
    expect(alert.causes).toEqual(['Buffalo Trace']);
    // The bottle has no menu price of its own, so its pour can't be checked.
    expect(report.noMenuPrice).toBe(1);
  });

  test('only cocktails linked to the bottle are affected, not one that just shares its name', () => {
    const before = [bottle({})];
    const report = priceRiseReport(before, applyUpdates(before, [bottle({ cost: 40 })]), [cocktail('typed', 'Typed-in Old Fashioned', undefined)]);
    expect(report.overTarget).toEqual([]);
  });

  test('a bigger bottle at a higher total price is not a rise (cost per ml went down)', () => {
    const before = [bottle({})];
    const report = priceRiseReport(before, applyUpdates(before, [bottle({ size_ml: 1000, cost: 30 })]), [cocktail('of', 'Old Fashioned', 'bt')]);
    expect(report.rises).toEqual([]);
    expect(report.overTarget).toEqual([]);
  });

  test('price drops and unchanged prices raise nothing', () => {
    const before = [bottle({})];
    expect(priceRiseReport(before, applyUpdates(before, [bottle({ cost: 24 })]), []).rises).toEqual([]);
    expect(priceRiseReport(before, applyUpdates(before, [bottle({})]), []).rises).toEqual([]);
  });

  test('a bottle\'s own pour going over target is reported too', () => {
    const before = [bottle({ menu_price: 6 })];
    // 1.5 oz of $26.50 is $1.57 (26% of $6, over a 20% spirit target already); at $40 it's $2.37.
    const report = priceRiseReport(before, applyUpdates(before, [bottle({ menu_price: 6, cost: 40 })]), []);
    expect(report.overTarget).toHaveLength(1);
    expect(report.overTarget[0].after.source).toBe('price_list');
    expect(report.overTarget[0].after.pct).toBeGreaterThan(report.overTarget[0].before.pct as number);
  });

  test('drinks newly over target come first; ones still on target are counted', () => {
    const before = [bottle({}), bottle({ id: 'cp', name: 'Campari', cost: 30 })];
    const after = applyUpdates(before, [bottle({ cost: 28.25 }), bottle({ id: 'cp', name: 'Campari', cost: 31 })]);
    const report = priceRiseReport(before, after, [
      cocktail('already', 'Already over', 'bt', '9'), // 23% before, 25% after
      cocktail('newly', 'Newly over', 'bt', '11'),
      cocktail('fine', 'Still fine', 'bt', '20'),
      cocktail('campari', 'Campari Soda', 'cp', '20'),
    ]);
    expect(report.overTarget.map((a) => a.after.name)).toEqual(['Newly over', 'Already over']);
    expect(report.overTarget.map((a) => a.newlyOver)).toEqual([true, false]);
    expect(report.stillOnTarget).toBe(2);
    expect(report.rises.map((r) => r.name)).toEqual(['Buffalo Trace', 'Campari']);
  });

  test('beer by the case compares the cost of one can', () => {
    const can = (cost: number, units: number) =>
      bottle({ id: 'ml', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, cost, units_per_case: units });
    // Same $28 case, but 12 cans instead of 24: each can doubled.
    const report = priceRiseReport([can(28, 24)], [can(28, 12)], []);
    expect(report.rises).toEqual([{ id: 'ml', name: 'Miller Lite', before: 28 / 24, after: 28 / 12 }]);
  });

  test('new bottles and bottles nobody updated are left alone', () => {
    const before = [bottle({})];
    const updated = applyUpdates(before, [bottle({ id: 'new', name: 'Brand new', cost: 99 })]);
    expect(updated).toEqual(before);
    expect(priceRiseReport(before, updated, []).rises).toEqual([]);
  });
});
