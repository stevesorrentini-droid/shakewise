import { test, expect } from '@playwright/test';
import {
  cleanInvoice,
  cleanLine,
  findMatch,
  nameKey,
  parseMoney,
  parseSizeMl,
  summaryText,
  toPriceItemInput,
} from '../../src/lib/invoice';
import { INVOICE_SCHEMA, invoiceFromResponse } from '../../src/lib/server/invoice-ai';
import type { PriceItem } from '../../src/lib/price-list';

const saved = (o: Partial<PriceItem>): PriceItem => ({
  id: 'bt',
  name: 'Buffalo Trace',
  category: 'spirit',
  type: 'Bourbon',
  format: 'bottle',
  size_ml: 750,
  cost: 26.5,
  units_per_case: null,
  menu_price: 9,
  pour_oz: null,
  ...o,
});

test.describe('Reading numbers off an invoice', () => {
  test('prices: $ signs and commas are fine; words and negatives are not', () => {
    expect(parseMoney('$1,234.50')).toBe(1234.5);
    expect(parseMoney(26.5)).toBe(26.5);
    expect(parseMoney('call for price')).toBeNull();
    expect(parseMoney(-3)).toBeNull();
  });

  test('sizes: ml, litres, ounces and keg sizes become millilitres', () => {
    expect(parseSizeMl('750ml')).toBe(750);
    expect(parseSizeMl('1.75L')).toBe(1750);
    expect(parseSizeMl('1 liter')).toBe(1000);
    expect(parseSizeMl('12 oz')).toBeCloseTo(354.88, 2);
    expect(parseSizeMl('1/2 bbl')).toBe(58673.84);
    expect(parseSizeMl(0)).toBeNull();
    expect(parseSizeMl('big')).toBeNull();
  });
});

test.describe('Cleaning what the AI read', () => {
  test('a normal bottle line is kept and ticked for saving', () => {
    const line = cleanLine({ name: ' Buffalo Trace ', category: 'spirit', type: 'Bourbon', size_ml: 750, format: 'bottle', price: '27.75' });
    expect(line).toMatchObject({ name: 'Buffalo Trace', size_ml: 750, cost: 27.75, format: 'bottle', include: true });
  });

  test('wine bought by the case is saved at its bottle price', () => {
    const line = cleanLine({ name: 'House Red', category: 'wine', size_ml: 750, format: 'case', price: 120, units_per_case: 12 });
    expect(line).toMatchObject({ format: 'bottle', cost: 10, units_per_case: null });
  });

  test('a beer case with no can count is treated as a single bottle', () => {
    expect(cleanLine({ name: 'Lager', category: 'beer', size_ml: 355, format: 'case', price: 30 })?.format).toBe('bottle');
  });

  test('fees and lines missing a price or size start unticked', () => {
    expect(cleanLine({ name: 'Fuel surcharge', category: 'other', price: 5 })?.include).toBe(false);
    expect(cleanLine({ name: 'Mystery Gin', category: 'spirit', size_ml: 750 })?.include).toBe(false);
    expect(cleanLine({ name: 'Mystery Gin', category: 'spirit', price: 20 })?.include).toBe(false);
  });

  test('junk is dropped, unknown categories become "other"', () => {
    expect(cleanLine(null)).toBeNull();
    expect(cleanLine({ category: 'spirit' })).toBeNull();
    expect(cleanLine({ name: 'Lemons', category: 'produce' })?.category).toBe('other');
    expect(cleanInvoice({ lines: 'nope' }).lines).toEqual([]);
    expect(cleanInvoice(undefined)).toEqual({ vendor: '', invoiceDate: '', lines: [] });
  });
});

test.describe('Matching invoice lines to your saved bottles', () => {
  test('names compare without sizes, case or punctuation', () => {
    expect(nameKey("Tito's Handmade Vodka 1.75L")).toBe('tito s handmade vodka');
  });

  test('"Buffalo Trace Bourbon 750ML" updates your saved Buffalo Trace', () => {
    const line = cleanLine({ name: 'Buffalo Trace Bourbon 750ML', category: 'spirit', size_ml: 750, format: 'bottle', price: 27.75 })!;
    expect(findMatch(line, [saved({})])?.id).toBe('bt');
  });

  test('a different size is a different bottle', () => {
    const line = cleanLine({ name: 'Buffalo Trace', category: 'spirit', size_ml: 1750, format: 'bottle', price: 55 })!;
    expect(findMatch(line, [saved({})])).toBeNull();
  });

  test('an update keeps your name, type, menu price and pour; only cost and size change', () => {
    const line = cleanLine({ name: 'Buffalo Trace Bourbon', category: 'spirit', size_ml: 750, format: 'bottle', price: 27.75 })!;
    const input = toPriceItemInput(line, saved({ pour_oz: 2 }));
    expect(input).toMatchObject({ id: 'bt', name: 'Buffalo Trace', type: 'Bourbon', cost: 27.75, menu_price: 9, pour_oz: 2 });
  });

  test('a new line becomes a new bottle with no id', () => {
    const line = cleanLine({ name: 'Miller Lite', category: 'beer', type: 'Lager', size_ml: 355, format: 'case', price: 28, units_per_case: 24 })!;
    const input = toPriceItemInput(line, null);
    expect(input).toEqual({ name: 'Miller Lite', type: 'Lager', category: 'beer', format: 'case', size_ml: 355, cost: 28, units_per_case: 24 });
  });

  test('the save summary reads like a person wrote it', () => {
    expect(summaryText({ added: 2, updated: 1, failed: 0 })).toBe('Saved 3 to your price list: 2 new, 1 price update.');
    expect(summaryText({ added: 0, updated: 2, failed: 1 })).toBe(
      "Saved 2 to your price list: 2 price updates. 1 couldn't be saved; fix them and save again.",
    );
  });
});

test.describe("Claude's reply", () => {
  test('the invoice is the JSON in the text block (any thinking before it is skipped)', () => {
    const reply = { content: [{ type: 'thinking' }, { type: 'text', text: '{"vendor":"RNDC","lines":[]}' }], stop_reason: 'end_turn' };
    expect(invoiceFromResponse(reply)).toEqual({ vendor: 'RNDC', lines: [] });
  });

  test('null fields from the AI become blanks to check, not made-up numbers', () => {
    const read = cleanInvoice({
      vendor: null,
      invoice_date: null,
      lines: [{ name: 'Mystery Gin', category: 'spirit', type: null, size_ml: null, format: 'bottle', price: null, units_per_case: null, quantity: null, note: 'price hard to read' }],
    });
    expect(read.vendor).toBe('');
    expect(read.lines[0]).toMatchObject({ type: '', size_ml: null, cost: null, note: 'price hard to read', include: false });
  });

  test('no text, broken JSON or a cut-off reply is an error, not an empty invoice', () => {
    expect(() => invoiceFromResponse({ content: [{ type: 'thinking' }] })).toThrow('The invoice could not be read.');
    expect(() => invoiceFromResponse({ content: [{ type: 'text', text: '{"lines": [' }] })).toThrow('The invoice could not be read.');
    expect(() => invoiceFromResponse({ content: [{ type: 'text', text: '{}' }], stop_reason: 'max_tokens' })).toThrow(
      'The invoice was too long to read in one go.',
    );
  });

  test('every object in the schema forbids extra fields (required by structured outputs)', () => {
    expect(INVOICE_SCHEMA.additionalProperties).toBe(false);
    expect(INVOICE_SCHEMA.properties.lines.items.additionalProperties).toBe(false);
    expect([...INVOICE_SCHEMA.properties.lines.items.required].sort()).toEqual(
      Object.keys(INVOICE_SCHEMA.properties.lines.items.properties).sort(),
    );
  });
});
