import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { defaultLeaveOut, newPlan, planBatch } from '../../src/lib/batch-plan';
import { batchCard, batchFileName, batchSheetPdfBytes, drinksWord } from '../../src/lib/batch-sheet';
import { exampleOldFashioned, ingredient, type SavedCocktail } from '../../src/lib/cocktails';

const oldFashioned = exampleOldFashioned();
const plan = (p: Partial<ReturnType<typeof newPlan>> = {}) => ({ ...newPlan('p', defaultLeaveOut(oldFashioned.rows)), ...p });
const cardFor = (c: SavedCocktail, p: ReturnType<typeof plan>) => batchCard(c, p, planBatch(c.rows, p));

test.describe('Batch sheets for the team', () => {
  test('a 1 L Old Fashioned with 20% water: what goes in, in ml and oz, water last', () => {
    const card = cardFor(oldFashioned, plan({ dilutionPct: 20 }));
    expect(card.name).toBe('Old Fashioned (example)');
    expect(card.summary).toEqual(['Makes 12 drinks', '1 L bottle', '20% water', 'Pour 2.75 oz (82 ml)']);
    expect(card.serve).toEqual([
      ['Glass', 'Rocks'],
      ['Ice', 'Large cube'],
      ['Garnish', 'Orange peel, Luxardo cherry'],
    ]);
    expect(card.ingredients).toEqual([
      ['721 ml (24.25 oz)', 'Buffalo Trace'],
      ['90 ml (3 oz)', 'Demerara syrup (house)'],
      ['23 ml (0.75 oz)', 'Angostura bitters'],
      ['167 ml (5.75 oz)', 'Water (filtered)'],
    ]);
  });

  test('the steps: the container, measuring, the water, labelling, and how to pour', () => {
    const card = cardFor(oldFashioned, plan({ dilutionPct: 20 }));
    expect(card.steps).toEqual([
      'Use a clean 1 L bottle.',
      'Measure in each ingredient above with a jigger or measuring cup.',
      'Add the water last: 167 ml (5.75 oz). It stands in for the ice melt from stirring or shaking.',
      'Close it and turn it gently a few times to mix.',
      "Label it: Old Fashioned (example) batch, today's date, your initials. Keep it in the fridge.",
      'To serve: pour 2.75 oz (82 ml) from the chilled batch into the glass, then add 1 Orange peel and 1 Luxardo cherry.',
    ]);
  });

  test('no water: each pour is stirred or shaken over ice; no water line or water step', () => {
    const card = cardFor(oldFashioned, plan({ containerMl: 750 }));
    expect(card.summary[0]).toBe('Makes 11 drinks'); // 10.97: the last pour is a splash short
    expect(card.summary[2]).toBe('No water added');
    expect(card.ingredients.map(([, what]) => what)).not.toContain('Water (filtered)');
    expect(card.steps.some((s) => s.startsWith('Add the water'))).toBe(false);
    expect(card.steps.at(-1)).toBe(
      'To serve: measure 2.25 oz (68 ml) into a mixing glass or tin, add 1 Orange peel and 1 Luxardo cherry, then stir or shake over ice as usual.',
    );
  });

  test('another size or a number of drinks: the container must hold the whole batch', () => {
    expect(cardFor(oldFashioned, plan({ containerMl: 2500 })).steps[0]).toBe('Use a clean container that holds at least 2.5 L.');
    expect(cardFor(oldFashioned, plan({ containerMl: 1892.705 })).steps[0]).toBe('Use a clean ½ gallon container.');
    const event = cardFor(oldFashioned, plan({ target: 'drinks', drinks: 40 }));
    expect(event.summary.slice(0, 2)).toEqual(['Makes 40 drinks', '2.74 L in all']);
    expect(event.steps[0]).toBe('Use a clean container that holds at least 2.74 L.');
  });

  test('fresh juice stays out of the batch and is added at service', () => {
    const daiquiri: SavedCocktail = {
      ...oldFashioned,
      name: 'Daiquiri',
      spec: undefined,
      rows: [ingredient('White rum', '2', 'oz', '', '', 'ml'), ingredient('Lime juice', '0.75', 'oz', '', '', 'ml'), ingredient('Simple syrup', '0.75', 'oz', '', '', 'ml')],
    };
    const card = cardFor(daiquiri, { ...newPlan('p', defaultLeaveOut(daiquiri.rows)), dilutionPct: 25 });
    expect(card.serve).toEqual([]);
    expect(card.ingredients.map(([, what]) => what)).toEqual(['White rum', 'Simple syrup', 'Water (filtered)']);
    expect(card.steps.at(-1)).toContain('then add 0.75 oz Lime juice.');
  });

  test('the PDF is made, one page per batch, and named after the cocktail', () => {
    const cards = [cardFor(oldFashioned, plan({ dilutionPct: 20 })), cardFor(oldFashioned, plan({ target: 'drinks', drinks: 40 }))];
    const bytes = batchSheetPdfBytes([cards[0]], new Date('2026-12-04T12:00:00'));
    const text = Buffer.from(bytes).toString('latin1');
    expect(text.startsWith('%PDF')).toBe(true);
    expect(text).toContain('Old Fashioned \\(example\\) batch');
    expect(text).toContain('721 ml \\(24.25 oz\\)');
    expect((Buffer.from(batchSheetPdfBytes(cards)).toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBe(2);
    expect(batchFileName([cards[0]])).toBe('old-fashioned-example-batch');
    expect(batchFileName(cards)).toBe('shakewise-batch-sheets');
    if (process.env.SAVE_PDF) writeFileSync(process.env.SAVE_PDF, Buffer.from(bytes));
  });

  test('drinks are counted the way the screen counts them', () => {
    expect(drinksWord(10.97)).toBe('11 drinks');
    expect(drinksWord(12.18)).toBe('12 drinks');
    expect(drinksWord(1)).toBe('1 drink');
  });
});
