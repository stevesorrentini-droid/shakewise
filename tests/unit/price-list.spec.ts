import { test, expect } from '@playwright/test';
import { normalizePriceItem, validatePriceItem, type PriceItemInput } from '../../src/lib/price-list';

const good: PriceItemInput = { name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', size_ml: 750, cost: 27.5 };

test.describe('Saving a bottle to the price list', () => {
  test('a normal bottle passes', () => {
    expect(validatePriceItem(good)).toBeNull();
  });

  test('a blank name is rejected', () => {
    expect(validatePriceItem({ ...good, name: '   ' })).toBe('Give the bottle a name.');
  });

  test('a negative cost is rejected', () => {
    expect(validatePriceItem({ ...good, cost: -1 })).toBe("Bottle cost can't be negative.");
  });

  test('a zero bottle size is rejected', () => {
    expect(validatePriceItem({ ...good, size_ml: 0 })).toBe('Bottle size must be more than zero.');
  });

  test('a free bottle ($0, e.g. a sample) is allowed', () => {
    expect(validatePriceItem({ ...good, cost: 0 })).toBeNull();
  });

  test('text is trimmed and cost rounded to cents before saving', () => {
    const clean = normalizePriceItem({ ...good, name: '  Buffalo Trace  ', type: ' Bourbon ', cost: 27.499 });
    expect(clean.name).toBe('Buffalo Trace');
    expect(clean.type).toBe('Bourbon');
    expect(clean.cost).toBe(27.5);
  });
});
