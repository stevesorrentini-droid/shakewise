import { test, expect } from '@playwright/test';
import { blankCocktail, exampleOldFashioned, fromCocktailRow, ingredient, isUntouchedExample, toCocktailRow, type IngredientRow } from '../../src/lib/cocktails';
import {
  bottlesText,
  cleanPlans,
  containerLabel,
  DASH_ML,
  defaultLeaveOut,
  formatMl,
  formatOz,
  ML_PER_GALLON,
  newPlan,
  planBatch,
  planSummary,
  rowMl,
  type BatchPlan,
} from '../../src/lib/batch-plan';

const row = (id: string, ...args: Parameters<typeof ingredient>): IngredientRow => ({ ...ingredient(...args), id });

/** Equal parts: 1 oz each. */
const negroni = [
  row('gin', 'Gin', '1', 'oz', '30', '750', 'ml'),
  row('campari', 'Campari', '1', 'oz', '36', '1000', 'ml'),
  row('vermouth', 'Sweet vermouth', '1', 'oz', '34', '1000', 'ml'),
  row('peel', 'Orange peel', '1', 'each', '0.15', '1', 'each'),
];

const plan = (p: Partial<BatchPlan>): BatchPlan => ({ ...newPlan('p', defaultLeaveOut(negroni)), ...p });

test.describe('Batching a cocktail', () => {
  test('equal parts in a 750 ml bottle, no water: 250 ml of each', () => {
    const b = planBatch(negroni, plan({ containerMl: 750 }));
    expect(b.lines.map((l) => [l.name, Math.round(l.batchMl * 100) / 100])).toEqual([
      ['Gin', 250],
      ['Campari', 250],
      ['Sweet vermouth', 250],
    ]);
    expect(b.waterMl).toBe(0);
    expect(b.totalMl).toBeCloseTo(750, 6);
    expect(b.drinks).toBeCloseTo(750 / (3 * 29.5735), 3); // 8.45 drinks
    expect(b.pourMl).toBeCloseTo(3 * 29.5735, 3);
    // The peel is a garnish: added per drink at service.
    expect(b.atService.map((a) => a.name)).toEqual(['Orange peel']);
  });

  test('20% water: the water is 20% of the drink, and everything still fills the container', () => {
    const b = planBatch(negroni, plan({ containerMl: 750, dilutionPct: 20 }));
    // 750 / 1.2 = 625 ml of drink, 208.33 of each, 125 ml water.
    expect(b.lines[0].batchMl).toBeCloseTo(208.333, 2);
    expect(b.waterMl).toBeCloseTo(125, 6);
    expect(b.totalMl).toBeCloseTo(750, 6);
    expect(b.pourMl).toBeCloseTo(3 * 29.5735 * 1.2, 3);
  });

  test('by number of drinks: 40 Negronis need 40 oz of each', () => {
    const b = planBatch(negroni, plan({ target: 'drinks', drinks: 40 }));
    expect(b.drinks).toBe(40);
    expect(b.lines[0].batchMl).toBeCloseTo(40 * 29.5735, 3);
    expect(formatOz(b.lines[0].batchMl)).toBe('40 oz');
  });

  test('cost: each ingredient priced for the whole batch, and how many bottles that is', () => {
    const b = planBatch(negroni, plan({ containerMl: 750 }));
    // 250 ml of a $30 750 ml gin = $10; 250 ml of $36 / 1 L Campari = $9; 250 ml of $34 / 1 L = $8.50.
    expect(b.lines.map((l) => Math.round((l.cost as number) * 100) / 100)).toEqual([10, 9, 8.5]);
    expect(b.batchCost).toBeCloseTo(27.5, 6);
    expect(b.lines[0].bottles).toBeCloseTo(1 / 3, 6);
    expect(b.lines[1].bottleMl).toBe(1000);
  });

  test('an ingredient without a price leaves the batch cost unknown rather than wrong', () => {
    const rows = [...negroni.slice(0, 2), row('vermouth', 'Sweet vermouth', '1', 'oz', '', '1000', 'ml')];
    expect(planBatch(rows, plan({})).batchCost).toBeNull();
  });

  test('dashes count as liquid (about 0.92 ml each)', () => {
    expect(DASH_ML).toBeCloseTo(0.924, 3);
    expect(rowMl({ quantity: '2', unit: 'dash' })).toBeCloseTo(1.848, 3);
    expect(rowMl({ quantity: '1', unit: 'each' })).toBeNull();
    expect(rowMl({ quantity: '', unit: 'oz' })).toBe(0);
  });

  test('fresh juice, egg and anything fizzy start outside the batch, to add at service', () => {
    const daiquiri = [
      row('rum', 'White rum', '2', 'oz', '', '', 'ml'),
      row('lime', 'Lime juice', '0.75', 'oz', '', '', 'ml'),
      row('syrup', 'Simple syrup', '0.75', 'oz', '', '', 'ml'),
      row('soda', 'Club soda', '2', 'oz', '', '', 'ml'),
      row('egg', 'Egg white', '0.5', 'oz', '', '', 'ml'),
    ];
    expect(defaultLeaveOut(daiquiri)).toEqual(['lime', 'soda', 'egg']);
    const b = planBatch(daiquiri, newPlan('p', defaultLeaveOut(daiquiri)));
    expect(b.lines.map((l) => l.name)).toEqual(['White rum', 'Simple syrup']);
    expect(b.atService.map((a) => `${a.quantity} ${a.unit} ${a.name}`)).toEqual(['0.75 oz Lime juice', '2 oz Club soda', '0.5 oz Egg white']);
    // Ticked back in, it's batched like anything else.
    expect(planBatch(daiquiri, newPlan('p', [])).lines).toHaveLength(5);
  });

  test('nothing to batch says so instead of dividing by zero', () => {
    const b = planBatch(negroni, plan({ leaveOut: ['gin', 'campari', 'vermouth'] }));
    expect(b.empty).toBe(true);
    expect(b.drinks).toBe(0);
  });

  test('stored plans are checked: bad values fall back, odd entries are dropped', () => {
    expect(
      cleanPlans([
        { id: 'a', target: 'drinks', containerMl: 1750, drinks: 30, dilutionPct: 20, leaveOut: ['x', 3] },
        { id: 'b', containerMl: -5, dilutionPct: 500, drinks: 'lots' },
        { nope: true },
        'junk',
      ]),
    ).toEqual([
      { id: 'a', target: 'drinks', containerMl: 1750, drinks: 30, dilutionPct: 20, leaveOut: ['x'] },
      { id: 'b', target: 'container', containerMl: 1000, drinks: 20, dilutionPct: 0, leaveOut: [] },
    ]);
    expect(cleanPlans('not a list')).toEqual([]);
  });

  test('sizes and labels read the way a bartender says them', () => {
    expect(formatMl(1183.4)).toBe('1,183 ml');
    expect(formatMl(ML_PER_GALLON)).toBe('3.79 L');
    expect(formatOz(59.1)).toBe('2 oz');
    expect(formatOz(22.2)).toBe('0.75 oz');
    expect(containerLabel(1750)).toBe('1.75 L bottle');
    expect(containerLabel(ML_PER_GALLON)).toBe('1 gallon');
    expect(containerLabel(2500)).toBe('2.5 L');
    expect(planSummary(plan({ containerMl: 1000, dilutionPct: 20 }))).toBe('1 L bottle · 20% water');
    expect(planSummary(plan({ target: 'drinks', drinks: 40 }))).toBe('40 drinks · no water');
  });
});

test('a line says its per-drink amount as the spec does, and how much of the bottle it uses', () => {
  const b = planBatch(negroni, newPlan('p', defaultLeaveOut(negroni)));
  expect(b.lines[0].perDrink).toBe('1 oz');
  expect(b.lines[0].bottleLabel).toBe('750 ml');
  expect(bottlesText(0.961, '750 ml')).toBe('96% of a 750 ml');
  expect(bottlesText(2.43, '1 L')).toBe('2.4 × 1 L');
  expect(bottlesText(0.001, '1 L')).toBe('1% of a 1 L');
});

test('a batch is saved with its cocktail and comes back the same; none is stored as empty', () => {
  const c = { ...blankCocktail(), batchPlans: [{ ...newPlan('p1', ['x']), containerMl: 1750, dilutionPct: 20 }] };
  expect(fromCocktailRow(toCocktailRow(c)).batchPlans).toEqual(c.batchPlans);
  expect(toCocktailRow(blankCocktail()).batch_plans).toBeNull();
  expect(fromCocktailRow(toCocktailRow(blankCocktail())).batchPlans).toBeUndefined();
});

test('batching the starter example makes it yours, so it is never tidied away with its batch', () => {
  const example = exampleOldFashioned();
  expect(isUntouchedExample(example)).toBe(true);
  expect(isUntouchedExample({ ...example, batchPlans: [newPlan('p', [])] })).toBe(false);
});
