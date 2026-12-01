import { test, expect } from '@playwright/test';
import { friendlyDbError, normalizePriceItem, unitPriceOf, validatePriceItem, type PriceItemInput,
  duplicateMessage,
  findDuplicate,
} from '../../src/lib/price-list';

const good: PriceItemInput = {
  name: 'Buffalo Trace',
  category: 'spirit',
  type: 'Bourbon',
  format: 'bottle',
  size_ml: 750,
  cost: 27.5,
  units_per_case: null,
};

test.describe('Saving a bottle to the price list', () => {
  test('a normal bottle passes', () => {
    expect(validatePriceItem(good)).toBeNull();
  });

  test('a blank name is rejected', () => {
    expect(validatePriceItem({ ...good, name: '   ' })).toBe('Give the bottle a name.');
  });

  test('a negative cost is rejected', () => {
    expect(validatePriceItem({ ...good, cost: -1 })).toBe("Cost can't be negative.");
  });

  test('a zero bottle size is rejected', () => {
    expect(validatePriceItem({ ...good, size_ml: 0 })).toBe('Size must be more than zero.');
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

const ipaCase: PriceItemInput = {
  name: 'Cigar City Jai Alai',
  category: 'beer',
  type: 'IPA',
  format: 'case',
  size_ml: 355,
  cost: 38,
  units_per_case: 24,
};

const lagerKeg: PriceItemInput = {
  name: 'House Lager',
  category: 'beer',
  type: 'Lager',
  format: 'keg',
  size_ml: 58673.8,
  cost: 180,
  units_per_case: null,
};

test.describe('Beer on the price list', () => {
  test('a case of 24 cans passes', () => {
    expect(validatePriceItem(ipaCase)).toBeNull();
  });

  test('a half-barrel keg passes (about 58,674 ml)', () => {
    expect(validatePriceItem(lagerKeg)).toBeNull();
  });

  test('a case needs a number of bottles or cans', () => {
    expect(validatePriceItem({ ...ipaCase, units_per_case: null })).toBe('Enter how many bottles or cans are in the case.');
    expect(validatePriceItem({ ...ipaCase, units_per_case: 0 })).toBe('Enter how many bottles or cans are in the case.');
  });

  test('only beer can be a keg or a case', () => {
    expect(validatePriceItem({ ...good, format: 'keg' })).toBe('Only beer can be a keg or a case.');
  });

  test('a $38 case of 24 costs $1.58 per can', () => {
    expect(unitPriceOf({ ...ipaCase, units_per_case: 24 }).cost).toBeCloseTo(38 / 24, 10);
  });

  test('a keg or a bottle is priced as one unit', () => {
    expect(unitPriceOf(lagerKeg)).toEqual({ cost: 180, sizeMl: 58673.8 });
    expect(unitPriceOf(good)).toEqual({ cost: 27.5, sizeMl: 750 });
  });

  test('units per case is dropped for anything that is not a case', () => {
    expect(normalizePriceItem({ ...good, units_per_case: 12 }).units_per_case).toBeNull();
  });
});

test.describe('Database errors are shown in plain language', () => {
  test('a missing column (code deployed before the database update) says the data is safe', () => {
    expect(friendlyDbError('column price_items.format does not exist')).toBe(
      'Shakewise is being updated. Your saved prices are safe. Try again in a few minutes.',
    );
  });

  test('a permission error suggests signing in again', () => {
    expect(friendlyDbError('permission denied for table price_items')).toContain('signing out and back in');
  });

  test('anything else passes through unchanged', () => {
    expect(friendlyDbError('Something unusual')).toBe('Something unusual');
  });
});

test.describe('Menu prices on the price list', () => {
  const bottle = {
    name: 'Buffalo Trace',
    category: 'spirit' as const,
    type: 'Bourbon',
    format: 'bottle' as const,
    size_ml: 750,
    cost: 26.5,
    units_per_case: null,
  };

  test('a menu price and pour size pass; a negative price or a 100 oz pour do not', () => {
    expect(validatePriceItem({ ...bottle, menu_price: 9, pour_oz: 2 })).toBeNull();
    expect(validatePriceItem({ ...bottle, menu_price: -1 })).toBe("Menu price can't be negative.");
    expect(validatePriceItem({ ...bottle, pour_oz: 100 })).toBe('That pour looks too big (64 oz max).');
  });

  test('menu price is rounded to cents, and left out when not set (older databases)', () => {
    expect(normalizePriceItem({ ...bottle, menu_price: 9.999 }).menu_price).toBe(10);
    expect('menu_price' in normalizePriceItem(bottle)).toBe(false);
  });
});

test.describe('Duplicate bottles', () => {
  const saved = [
    { id: 'bt', name: 'Buffalo Trace', category: 'spirit' as const, type: 'Bourbon', format: 'bottle' as const, size_ml: 750, cost: 26.5, units_per_case: null },
  ];
  const input = { name: 'Buffalo Trace', category: 'spirit' as const, type: 'Bourbon', format: 'bottle' as const, size_ml: 750, cost: 27, units_per_case: null };

  test('the same bottle with different case or spacing is a duplicate', () => {
    expect(findDuplicate({ ...input, name: '  buffalo   TRACE ' }, saved)?.id).toBe('bt');
    expect(duplicateMessage(saved[0])).toBe('Buffalo Trace (750 ml) is already on your list. Pick it to update its price instead.');
  });

  test('a different size, a different category, or updating the bottle itself is not', () => {
    expect(findDuplicate({ ...input, size_ml: 1750 }, saved)).toBeNull();
    expect(findDuplicate({ ...input, category: 'wine' }, saved)).toBeNull();
    expect(findDuplicate({ ...input, id: 'bt' }, saved)).toBeNull();
  });
});
