import { test, expect } from '@playwright/test';
import { receivedByItem, unitsText } from '../../src/lib/deliveries';
import { cleanLine } from '../../src/lib/invoice';

test.describe('What an invoice says arrived', () => {
  test('quantities are kept in the line\'s own buy unit: bottles, cases or kegs', () => {
    expect(cleanLine({ name: 'Buffalo Trace', category: 'spirit', size_ml: 750, format: 'bottle', price: 27.75, quantity: 6 })?.quantity).toBe(6);
    expect(
      cleanLine({ name: 'Miller Lite', category: 'beer', size_ml: 355, format: 'case', units_per_case: 24, price: 28, quantity: 2 })?.quantity,
    ).toBe(2);
    expect(cleanLine({ name: 'Modelo', category: 'beer', size: '1/2 bbl', format: 'keg', price: 189, quantity: '1' })?.quantity).toBe(1);
  });

  test('wine bought by the case becomes bottles, so 2 cases of 12 arrived as 24 bottles', () => {
    const line = cleanLine({ name: 'Kim Crawford', category: 'wine', size_ml: 750, format: 'case', units_per_case: 12, price: 138, quantity: 2 })!;
    expect(line).toMatchObject({ format: 'bottle', cost: 11.5, quantity: 24 });
  });

  test('a case with no bottle count gives no quantity (cases and bottles can\'t be mixed up)', () => {
    expect(cleanLine({ name: 'Mystery Red', category: 'wine', size_ml: 750, format: 'case', price: 138, quantity: 2 })?.quantity).toBeNull();
  });

  test('missing, zero, negative or silly quantities are left empty', () => {
    for (const quantity of [null, 0, -3, 'two', 1e9]) {
      expect(cleanLine({ name: 'Campari', category: 'spirit', size_ml: 1000, price: 31, quantity })?.quantity).toBeNull();
    }
  });
});

test.describe('Adding up deliveries for a count', () => {
  test('per bottle, rounded, ignoring anything that isn\'t a positive amount', () => {
    expect(
      receivedByItem([
        { priceItemId: 'bt', units: 4 },
        { priceItemId: 'bt', units: 2 },
        { priceItemId: 'ml', units: 0.1 },
        { priceItemId: 'ml', units: 0.2 },
        { priceItemId: 'x', units: 0 },
        { priceItemId: 'y', units: -1 },
      ]),
    ).toEqual({ bt: 6, ml: 0.3 });
  });

  test('typed the way the count sheet shows it', () => {
    expect(unitsText(6)).toBe('6');
    expect(unitsText(2.5)).toBe('2.5');
    expect(unitsText(0.1 + 0.2)).toBe('0.3');
  });
});
