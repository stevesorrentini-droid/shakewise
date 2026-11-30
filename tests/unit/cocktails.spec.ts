import { test, expect } from '@playwright/test';
import { exampleOldFashioned, fromCocktailRow, newId, toCocktailRow } from '../../src/lib/cocktails';

test.describe('Cocktail sync: builder <-> database', () => {
  test('a cocktail survives the round trip unchanged', () => {
    const original = exampleOldFashioned();
    expect(fromCocktailRow(toCocktailRow(original))).toEqual(original);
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
