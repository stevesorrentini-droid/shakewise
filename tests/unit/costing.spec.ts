import { test, expect } from '@playwright/test';
import {
  BOTTLE_SIZES_ML,
  CostingError,
  KEG_SIZES_OZ,
  cocktailCost,
  costPct,
  costPerOz,
  formatMoney,
  formatPct,
  kegCostPerOz,
  mlToOz,
  pourCost,
  poursPerContainer,
  priceCheck,
  suggestedPrice,
  targetStatus,
  unitCostFromCase,
  unitCostFor,
  type Ingredient,
  formatPctVsTarget,
  formatTarget,
  isValidTarget,
} from '../../src/lib/costing';

// Known answers. If one of these changes, a price on a real menu is wrong.

test.describe('Spirits: Buffalo Trace, $28 for 750 ml, 1.5 oz pour', () => {
  const perOz = costPerOz(28, BOTTLE_SIZES_ML.fifth);
  const pour = pourCost(perOz, 1.5);

  test('costs $1.10 per oz', () => {
    expect(formatMoney(perOz)).toBe('$1.10');
  });

  test('a 1.5 oz pour costs $1.66', () => {
    expect(formatMoney(pour)).toBe('$1.66');
  });

  test('gives 16 full pours per bottle', () => {
    expect(poursPerContainer(mlToOz(750), 1.5)).toBe(16);
  });

  test('at $12 the cost is 13.8% and on target', () => {
    const pct = costPct(pour, 12);
    expect(formatPct(pct)).toBe('13.8%');
    expect(targetStatus(pct, 0.2)).toBe('On target');
  });

  test('at $6 the cost is 27.6% and over target', () => {
    const pct = costPct(pour, 6);
    expect(formatPct(pct)).toBe('27.6%');
    expect(targetStatus(pct, 0.2)).toBe('Over target');
  });

  test('suggested price at 20% rounds up to $8.50', () => {
    expect(formatMoney(suggestedPrice(pour, 0.2))).toBe('$8.50');
  });
});

test.describe('Cocktails: sample Old Fashioned', () => {
  // Sample prices for testing. Replace with real Zoto / The Park costs later.
  const oldFashioned: Ingredient[] = [
    { name: 'Buffalo Trace', quantity: 2, unit: 'oz', unitCost: costPerOz(28, 750) },
    { name: 'Demerara syrup', quantity: 0.25, unit: 'oz', unitCost: 0.12 },
    { name: 'Angostura bitters', quantity: 2, unit: 'dash', unitCost: 0.025 },
    { name: 'Orange peel', quantity: 1, unit: 'each', unitCost: 0.15 },
    { name: 'Luxardo cherry', quantity: 1, unit: 'each', unitCost: 0.4 },
  ];

  test('costs $2.84 per serving', () => {
    expect(formatMoney(cocktailCost(oldFashioned))).toBe('$2.84');
  });

  test('at $14 it runs 20.3%, over a 20% target, suggested $14.25', () => {
    const check = priceCheck(cocktailCost(oldFashioned), 0.2, 14);
    expect(formatPct(check.pct!)).toBe('20.3%');
    expect(check.status).toBe('Over target');
    expect(formatMoney(check.suggested)).toBe('$14.25');
  });

  test('an empty spec is rejected', () => {
    expect(() => cocktailCost([])).toThrow('Add at least one ingredient.');
  });
});

test.describe('Beer', () => {
  test('half barrel at $180, 16 oz pour, no waste: 124 pours at $1.45', () => {
    const perOz = kegCostPerOz(180, KEG_SIZES_OZ.halfBarrel);
    expect(poursPerContainer(KEG_SIZES_OZ.halfBarrel, 16)).toBe(124);
    expect(formatMoney(pourCost(perOz, 16))).toBe('$1.45');
  });

  test('10% foam and line loss: 111 pours at $1.61', () => {
    const perOz = kegCostPerOz(180, KEG_SIZES_OZ.halfBarrel, 0.1);
    expect(poursPerContainer(KEG_SIZES_OZ.halfBarrel, 16, 0.1)).toBe(111);
    expect(formatMoney(pourCost(perOz, 16))).toBe('$1.61');
  });

  test('a $36 case of 24 cans costs $1.50 a can', () => {
    expect(formatMoney(unitCostFromCase(36, 24))).toBe('$1.50');
  });
});

test.describe('Wine and sake', () => {
  test('wine: $20 bottle, 5 oz glass = $3.94 and 5 glasses', () => {
    const perOz = costPerOz(20, BOTTLE_SIZES_ML.fifth);
    expect(formatMoney(pourCost(perOz, 5))).toBe('$3.94');
    expect(poursPerContainer(mlToOz(750), 5)).toBe(5);
  });

  test('sake: $30 for 720 ml, 3 oz pour = $3.70 and 8 pours', () => {
    const perOz = costPerOz(30, BOTTLE_SIZES_ML.sakeStandard);
    expect(formatMoney(pourCost(perOz, 3))).toBe('$3.70');
    expect(poursPerContainer(mlToOz(720), 3)).toBe(8);
  });
});

test.describe('Bad inputs are rejected with a clear message', () => {
  test('negative bottle cost', () => {
    expect(() => costPerOz(-5, 750)).toThrow("Bottle cost can't be negative.");
  });

  test('zero sell price', () => {
    expect(() => costPct(1.66, 0)).toThrow('Sell price must be more than zero.');
  });

  test('100% waste', () => {
    expect(() => costPerOz(28, 750, 1)).toThrow(CostingError);
  });

  test('target of 0%', () => {
    expect(() => suggestedPrice(1.66, 0)).toThrow('Target must be between 1% and 99%.');
  });
});

test.describe('Rounding', () => {
  test('an exact price is not bumped to the next 25 cents', () => {
    expect(formatMoney(suggestedPrice(2, 0.2))).toBe('$10.00');
  });

  test('no sell price yet: still get a suggested price', () => {
    const check = priceCheck(1.66, 0.2);
    expect(check.pct).toBeNull();
    expect(formatMoney(check.suggested)).toBe('$8.50');
  });
});

test.describe('Buying units', () => {
  test('$28 for 750 ml used by the oz matches the bottle math', () => {
    expect(unitCostFor(28, 750, 'ml', 'oz')).toBeCloseTo(costPerOz(28, 750), 10);
  });

  test('a 1 L bottle used by the ml', () => {
    expect(unitCostFor(24, 1, 'L', 'ml')).toBeCloseTo(0.024, 10);
  });

  test('$20 for a jar of 50 cherries = $0.40 each', () => {
    expect(formatMoney(unitCostFor(20, 50, 'each', 'each'))).toBe('$0.40');
  });

  test('buying by the each but pouring by the oz is rejected', () => {
    expect(() => unitCostFor(20, 50, 'each', 'oz')).toThrow(CostingError);
  });
});

test.describe('Cost % next to its target', () => {
  test('within 0.1 point of the target it shows two decimals, so it never contradicts the label', () => {
    expect(formatPctVsTarget(0.2004, 0.2)).toBe('20.04%'); // over target: must not read "20.0%"
    expect(formatPctVsTarget(0.1996, 0.2)).toBe('19.96%');
    expect(formatPctVsTarget(0.2, 0.2)).toBe('20.00%');
    expect(formatPctVsTarget(2.6000000000000005 / 13, 0.2)).toBe('20.00%');
  });

  test('farther from the target it keeps one decimal', () => {
    expect(formatPctVsTarget(0.2028, 0.2)).toBe('20.3%');
    expect(formatPctVsTarget(0.6572, 0.3)).toBe('65.7%');
    expect(formatPctVsTarget(0.201, 0.2)).toBe('20.1%'); // exactly 0.1 point away
  });
});

test.describe('Target cost % boundaries (1% to 99%, both included)', () => {
  test('1% and 99% are allowed; just outside them is not', () => {
    expect(isValidTarget(0.01)).toBe(true);
    expect(isValidTarget(0.99)).toBe(true);
    expect(isValidTarget(0.2)).toBe(true);
    expect(isValidTarget(0.005)).toBe(false); // 0.5%: used to slip through and suggest $331.25 a pour
    expect(isValidTarget(0.995)).toBe(false); // 99.5%
    expect(isValidTarget(0)).toBe(false);
    expect(isValidTarget(1.5)).toBe(false);
    expect(isValidTarget(-0.05)).toBe(false);
    expect(isValidTarget(Number.NaN)).toBe(false);
  });

  test('the suggested price refuses targets the message says are not allowed', () => {
    expect(() => suggestedPrice(1.57, 0.005)).toThrow('Target must be between 1% and 99%.');
    expect(() => suggestedPrice(1.57, 0.995)).toThrow('Target must be between 1% and 99%.');
    expect(suggestedPrice(1.57, 0.01)).toBe(157);
    expect(suggestedPrice(1.57, 0.99)).toBe(1.75);
  });

  test('target labels keep their decimals', () => {
    expect(formatTarget(0.2)).toBe('20%');
    expect(formatTarget(0.185)).toBe('18.5%');
    expect(formatTarget(0.01)).toBe('1%');
  });
});

test('money over $999 gets a thousands comma, so $2,642.00 of sales reads as it should', () => {
  expect(formatMoney(2642)).toBe('$2,642.00');
  expect(formatMoney(1250.5)).toBe('$1,250.50');
  expect(formatMoney(999.999)).toBe('$1,000.00');
  expect(formatMoney(-1234.5)).toBe('−$1,234.50');
  expect(formatMoney(27)).toBe('$27.00');
});
