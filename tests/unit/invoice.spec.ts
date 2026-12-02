import { test, expect } from '@playwright/test';
import {
  cleanInvoice,
  cleanLine,
  findMatch,
  matchCandidate,
  nameKey,
  parseMoney,
  parseSizeMl,
  snapKegSize,
  summaryText,
  toPriceItemInput,
} from '../../src/lib/invoice';
import { INVOICE_SCHEMA, invoiceFromResponse } from '../../src/lib/server/invoice-ai';
import type { PriceItem } from '../../src/lib/price-list';
import { KEG_OPTIONS } from '../../src/lib/bottle-types';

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

  test('a beer case with no can count keeps its case price and asks for the count (it used to save $30 as one can)', () => {
    const line = cleanLine({ name: 'Lager', category: 'beer', size_ml: 355, format: 'case', price: 30 })!;
    expect(line).toMatchObject({ format: 'case', cost: 30, units_per_case: null, include: false });
    expect(line.note).toContain('Enter how many cans or bottles are in the case.');
  });

  test('apostrophes never make two bottles out of one (a re-import saved Maker\'s Mark twice)', () => {
    expect(nameKey("Maker's Mark")).toBe(nameKey('Makers Mark'));
    expect(nameKey('Tito’s Handmade')).toBe(nameKey("Tito's Handmade"));
    expect(nameKey('Titos Handmade')).toBe(nameKey("Tito's Handmade"));
    const list = [saved({ id: 'mm', name: 'Makers Mark', category: 'spirit', type: 'Bourbon', size_ml: 1750, cost: 52 })];
    const line = cleanLine({ name: "Maker's Mark", category: 'spirit', type: 'Bourbon', size_ml: 1750, price: 52 })!;
    expect(matchCandidate(line, list)).toMatchObject({ item: { id: 'mm' }, exact: true });
    expect(findMatch(line, list)?.id).toBe('mm');
  });

  test('a keg read as a case ("Pack: 1/6 bbl" on a bar\'s sheet) is saved as a keg (it was left unticked)', () => {
    const line = cleanLine({ name: 'Lagunitas IPA', category: 'beer', type: 'IPA', size_ml: 19534.43, format: 'case', units_per_case: null, price: 98 })!;
    expect(line).toMatchObject({ format: 'keg', size_ml: KEG_OPTIONS[2].ml, units_per_case: null, cost: 98, include: true, note: '' });
    // Same when the size comes as text, or the AI called it a bottle.
    expect(cleanLine({ name: 'Modelo', category: 'beer', size: '1/2 bbl', format: 'bottle', price: 189 })).toMatchObject({
      format: 'keg',
      size_ml: KEG_OPTIONS[0].ml,
      include: true,
    });
  });

  test('a real case with its count stays a case, even if its size looks big', () => {
    expect(cleanLine({ name: 'Miller Lite', category: 'beer', size_ml: 355, format: 'case', units_per_case: 24, price: 28 })).toMatchObject({
      format: 'case',
      units_per_case: 24,
      include: true,
    });
    expect(cleanLine({ name: 'Odd', category: 'beer', size_ml: 8520, format: 'case', units_per_case: 24, price: 28 })).toMatchObject({ format: 'case' });
  });

  test('only beer becomes a keg: a 5 L box of wine stays a bottle', () => {
    expect(cleanLine({ name: 'Franzia', category: 'wine', size_ml: 5000, format: 'bottle', price: 18 })).toMatchObject({ format: 'bottle', size_ml: 5000 });
  });

  test('a keg with no size asks for one of the three keg sizes', () => {
    const line = cleanLine({ name: 'Guinness', category: 'beer', size_ml: null, format: 'keg', price: 210 })!;
    expect(line).toMatchObject({ format: 'keg', size_ml: null, include: false });
    expect(line.note).toBe('Pick the keg size: 1/2, 1/4 or 1/6 barrel.');
  });

  test('keg sizes close to a standard keg snap to it; others are kept', () => {
    expect(snapKegSize(58673.84)).toBe(KEG_OPTIONS[0].ml);
    expect(snapKegSize(19534.43)).toBe(KEG_OPTIONS[2].ml);
    expect(snapKegSize(30000)).toBe(30000); // a 30 L European keg
    expect(snapKegSize(null)).toBeNull();
  });

  test('wine by the case with no bottle count is not saved at the case price (it was 12x too high)', () => {
    const line = cleanLine({ name: 'Kim Crawford Sauvignon Blanc', category: 'wine', size_ml: 750, format: 'case', price: 144 })!;
    expect(line).toMatchObject({ format: 'bottle', cost: null, include: false });
    expect(line.note).toBe('$144.00 is the case price. Enter the price of one bottle.');
  });

  test('credits and returns are shown but never saved', () => {
    for (const price of [-28, '-28.00', '($28.00)', '- $28']) {
      const line = cleanLine({ name: 'Buffalo Trace', category: 'spirit', size_ml: 750, format: 'bottle', price, note: null })!;
      expect(line, String(price)).toMatchObject({ cost: null, include: false, note: 'Credit or return. Not saved.' });
    }
  });

  test('free goods at $0.00 are not saved (every drink using it would look free)', () => {
    const line = cleanLine({ name: 'Buffalo Trace', category: 'spirit', size_ml: 750, format: 'bottle', price: '0.00', note: 'promo' })!;
    expect(line).toMatchObject({ cost: null, include: false, note: 'promo No charge (free goods or a promo). Not saved.' });
  });

  test('a size too small to be real (1.75 meant litres) is left for you to enter', () => {
    const line = cleanLine({ name: 'Grey Goose', category: 'spirit', size_ml: 1.75, format: 'bottle', price: 52 })!;
    expect(line).toMatchObject({ size_ml: null, include: false, note: 'Size unclear. Enter it in ml (1.75 L is 1750).' });
    expect(parseSizeMl(50)).toBe(50); // a mini is real
  });

  test('the same bottle twice on one invoice: only the first is ticked', () => {
    const line = { category: 'spirit', size_ml: 750, format: 'bottle', note: null };
    const read = cleanInvoice({
      lines: [
        { ...line, name: 'Buffalo Trace', price: 28 },
        { ...line, name: 'Campari', price: 30 },
        { ...line, name: 'BUFFALO TRACE 750ML', price: 26.5 },
      ],
    });
    expect(read.lines.map((l) => l.include)).toEqual([true, true, false]);
    expect(read.lines[2].note).toBe('Same bottle as line 1; only one is saved. Tick this one instead to use its price.');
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
    expect(nameKey("Tito's Handmade Vodka 1.75L")).toBe('titos handmade vodka');
  });

  test('"Buffalo Trace Bourbon 750ML" updates your saved Buffalo Trace', () => {
    const line = cleanLine({ name: 'Buffalo Trace Bourbon 750ML', category: 'spirit', size_ml: 750, format: 'bottle', price: 27.75 })!;
    expect(findMatch(line, [saved({})])?.id).toBe('bt');
  });

  test('a similar name at a very different price is not assumed to be your bottle', () => {
    // "Jameson Black Barrel" used to overwrite your "Jameson".
    const jameson = saved({ id: 'j', name: 'Jameson', type: 'Irish', cost: 27 });
    const blackBarrel = cleanLine({ name: 'Jameson Black Barrel', category: 'spirit', size_ml: 750, format: 'bottle', price: 38 })!;
    expect(findMatch(blackBarrel, [jameson])).toBeNull();
    expect(matchCandidate(blackBarrel, [jameson])).toEqual({ item: jameson, exact: false }); // offered as a question instead
  });

  test('a similar name at a similar price is your bottle', () => {
    const titos = saved({ id: 't', name: "Tito's", type: 'Vodka', cost: 20 });
    const line = cleanLine({ name: "Tito's Handmade Vodka", category: 'spirit', size_ml: 750, format: 'bottle', price: 21 })!;
    expect(findMatch(line, [titos])?.id).toBe('t');
  });

  test('your choice in the review wins over the guess', () => {
    const jameson = saved({ id: 'j', name: 'Jameson', cost: 27 });
    const line = cleanLine({ name: 'Jameson Black Barrel', category: 'spirit', size_ml: 750, format: 'bottle', price: 38 })!;
    expect(findMatch({ ...line, matchId: 'j' }, [jameson])?.id).toBe('j');
    const exact = cleanLine({ name: 'Jameson', category: 'spirit', size_ml: 750, format: 'bottle', price: 28 })!;
    expect(findMatch({ ...exact, matchId: null }, [jameson])).toBeNull();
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
