import { test, expect } from '@playwright/test';
import { blankCocktail, exampleOldFashioned, ingredient, type SavedCocktail } from '../../src/lib/cocktails';
import { amountText, specCard, specFileName, specSheetPdfBytes } from '../../src/lib/spec-sheet';

const pdfString = (bytes: ArrayBuffer) => Buffer.from(bytes).toString('latin1');
const pages = (pdf: string) => (pdf.match(/\/Type \/Page[^s]/g) ?? []).length;

test.describe('Spec sheets', () => {
  test('amounts read the way a bartender says them', () => {
    expect(amountText({ quantity: '2', unit: 'oz' })).toBe('2 oz');
    expect(amountText({ quantity: '0.75', unit: 'oz' })).toBe('0.75 oz');
    expect(amountText({ quantity: '15', unit: 'ml' })).toBe('15 ml');
    expect(amountText({ quantity: '1', unit: 'dash' })).toBe('1 dash');
    expect(amountText({ quantity: '2', unit: 'dash' })).toBe('2 dashes');
    expect(amountText({ quantity: '1', unit: 'each' })).toBe('1');
    expect(amountText({ quantity: ' ', unit: 'oz' })).toBe('');
  });

  test('the example Old Fashioned as a card: amounts, build and steps, nothing about cost', () => {
    expect(specCard(exampleOldFashioned())).toEqual({
      name: 'Old Fashioned (example)',
      details: [
        ['Glass', 'Rocks'],
        ['Ice', 'Large cube'],
        ['Method', 'Stirred'],
        ['Garnish', 'Orange peel, Luxardo cherry'],
      ],
      ingredients: ['2 oz Buffalo Trace', '0.25 oz Demerara syrup (house)', '2 dashes Angostura bitters', '1 Orange peel', '1 Luxardo cherry'],
      steps: [
        'Add bourbon, syrup and bitters to a mixing glass with ice',
        'Stir 30 seconds',
        'Strain over a large cube',
        'Express the orange peel over the top; garnish',
      ],
    });
  });

  test('blank rows and empty spec parts are left off; typed numbering and bullets are not doubled', () => {
    const c: SavedCocktail = {
      ...blankCocktail(),
      name: '  ',
      rows: [ingredient('Gin', '2', 'oz', '30', '1', 'L'), ingredient('', '', 'oz', '', '750', 'ml'), ingredient('Tonic', '', 'oz', '', '', 'ml')],
      spec: { glass: 'Highball', ice: '', method: '', garnish: '  ', steps: '1. Build over ice\n\n- Top with tonic\n2) Lime wedge' },
    };
    expect(specCard(c)).toEqual({
      name: 'Untitled cocktail',
      details: [['Glass', 'Highball']],
      ingredients: ['2 oz Gin', 'Tonic'],
      steps: ['Build over ice', 'Top with tonic', 'Lime wedge'],
    });
  });

  test('the PDF has the drink and its build, and no prices', () => {
    const pdf = pdfString(specSheetPdfBytes([specCard(exampleOldFashioned())], new Date('2026-12-02T12:00:00')));
    expect(pdf.startsWith('%PDF-')).toBe(true);
    // Brackets are escaped inside a PDF: "(example)" is stored as "\(example\)".
    for (const text of ['Old Fashioned \\(example\\)', '2 oz Buffalo Trace', 'Glass: Rocks', 'Stir 30 seconds', 'Dec 2, 2026']) {
      expect(pdf, text).toContain(text);
    }
    // Only what's printed on the page: the text inside "(...) Tj" drawing commands.
    const printed = [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1]).join('\n');
    expect(printed).toContain('Buffalo Trace');
    expect(printed).not.toContain('$');
    expect(printed).not.toMatch(/\b(28|14|3\.84)\b/); // the example's bottle cost, menu price, syrup cost
  });

  test('many cocktails flow onto more pages, and a card is never cut in half', () => {
    const cards = Array.from({ length: 12 }, (_, i) => specCard({ ...exampleOldFashioned(), name: `Drink ${i + 1}` }));
    const pdf = pdfString(specSheetPdfBytes(cards));
    expect(pages(pdf)).toBeGreaterThanOrEqual(3);
    for (let i = 1; i <= 12; i++) expect(pdf).toContain(`Drink ${i}`);
  });

  test('file names', () => {
    expect(specFileName([specCard({ ...blankCocktail(), name: 'Piña Colada #2' })])).toBe('pina-colada-2-spec');
    expect(specFileName([])).toBe('shakewise-spec-sheets');
    expect(specFileName([specCard(blankCocktail()), specCard(blankCocktail())])).toBe('shakewise-spec-sheets');
  });
});
