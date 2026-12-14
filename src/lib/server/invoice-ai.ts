import Anthropic from '@anthropic-ai/sdk';
import type { InvoiceMediaType } from '../invoice';

/**
 * Reads a distributor invoice (photo or PDF) with Claude and returns the raw lines.
 * Server only: needs ANTHROPIC_API_KEY (secret). INVOICE_AI_MODEL can switch models.
 * The result is cleaned by cleanInvoice() in src/lib/invoice.ts before anyone sees it.
 */

export const DEFAULT_INVOICE_MODEL = 'claude-sonnet-5-5';

let client: Anthropic | null = null;
export function getAnthropic(): Anthropic | null {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  client ??= new Anthropic({ apiKey: key });
  return client;
}

const SYSTEM = `You read beverage distributor invoices for a bar or restaurant and copy out every product line.

Rules:
- One entry per product line. Skip totals, taxes, deposits and delivery fees, or mark them category "other".
- name: brand and product as a bartender would say it (e.g. "Buffalo Trace", "Tito's Vodka", "Kim Crawford Sauvignon Blanc"). Leave out sizes, pack counts and item codes.
- category: spirit, wine, sake, beer, or other (mixers, syrups, garnish, non-drinks, fees).
- type: the style a bar groups it by, e.g. Bourbon, Tequila, Gin, Red, White, Sparkling, Junmai, IPA, Lager. Empty if unknown.
- size_ml: size of ONE bottle or can in millilitres (1.75L = 1750, 1L = 1000, 12 oz = 355). For a keg, the keg size (1/2 bbl = 58673.84, 1/4 bbl = 29336.92, 1/6 bbl = 19534.43).
- format: "keg" for draft kegs, including any size written as a barrel fraction (1/2 bbl, 1/4 bbl, 1/6 bbl, half barrel, quarter barrel, sixtel) or as 20L/30L/50L, even when it sits in a column named Pack or Case. "case" only for beer bought as a case/pack of cans or bottles. Otherwise "bottle".
- price: for format "bottle", the price of ONE bottle (if only a case price is shown, divide by the bottles per case). For "case", the price of the whole case. For "keg", the price of one keg. Use the price after any line discount, before tax and deposits. A plain number, no $ sign.
- units_per_case: bottles or cans per case, only for format "case".
- quantity: how many were ordered (bottles, cases or kegs), if shown.
- note: a few plain words when something is unclear (e.g. "price hard to read", "size not shown"). Empty otherwise.
Never invent a price or size you cannot see; use null and say so in note.`;

const nullable = (type: 'string' | 'number' | 'integer') => ({ anyOf: [{ type }, { type: 'null' }] });

/**
 * The JSON Claude must return (structured outputs: works on every model).
 * Unknown values are null rather than guessed; cleanInvoice() turns them into "needs a check".
 */
export const INVOICE_SCHEMA = {
  type: 'object',
  properties: {
    vendor: nullable('string'),
    invoice_date: nullable('string'),
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          category: { type: 'string', enum: ['spirit', 'wine', 'sake', 'beer', 'other'] },
          type: nullable('string'),
          size_ml: nullable('number'),
          format: { type: 'string', enum: ['bottle', 'case', 'keg'] },
          price: nullable('number'),
          units_per_case: nullable('integer'),
          quantity: nullable('number'),
          note: nullable('string'),
        },
        required: ['name', 'category', 'type', 'size_ml', 'format', 'price', 'units_per_case', 'quantity', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['vendor', 'invoice_date', 'lines'],
  additionalProperties: false,
} as const;

type ReplyBlock = { type: string; text?: string; input?: unknown };

/** Pulls the invoice JSON out of Claude's reply (the text block). Throws when there isn't any. */
export function invoiceFromResponse(message: { content: ReplyBlock[]; stop_reason?: string | null }): unknown {
  if (message.stop_reason === 'max_tokens') throw new Error('The invoice was too long to read in one go.');
  const text = message.content.find((b) => b.type === 'text' && b.text)?.text;
  if (!text) throw new Error('The invoice could not be read.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The invoice could not be read.');
  }
}

const BOTTLE_LIST_SYSTEM = `You read a bar or restaurant's own bottle list: an inventory sheet, order guide, price list or back-bar list they keep. Copy out every drink product on it.

Rules:
- One entry per product. Skip section headings, totals, blank rows and column headings.
- name: brand and product as a bartender would say it (e.g. "Buffalo Trace", "Tito's Vodka", "Kim Crawford Sauvignon Blanc"). Leave out sizes, pack counts and item codes.
- category: spirit, wine, sake, beer, or other (mixers, syrups, juice, garnish, supplies, food, anything not a drink). Use section headings for context: a row under "Vodka" is a spirit.
- type: the style a bar groups it by, e.g. Bourbon, Tequila, Gin, Vodka, Red, White, Sparkling, Junmai, IPA, Lager. Use the list's own section or category column when it has one. Empty if unknown.
- size_ml: size of ONE bottle or can in millilitres (1.75L = 1750, 1L = 1000, 750 = 750, 12 oz = 355). For a keg, the keg size (1/2 bbl = 58673.84, 1/4 bbl = 29336.92, 1/6 bbl = 19534.43).
- format: "keg" for draft kegs, including any size written as a barrel fraction (1/2 bbl, 1/4 bbl, 1/6 bbl, half barrel, quarter barrel, sixtel) or as 20L/30L/50L, even when it sits in a column named Pack or Case. "case" only for beer kept as a case/pack of cans or bottles, with units_per_case set to the count. Otherwise "bottle".
- price: what the bar PAYS (cost, unit cost, bottle cost, wholesale), never the menu or selling price. If a row shows both, use the cost. For format "bottle", the cost of ONE bottle (if only a case cost is shown, divide by the bottles per case). For "case", the whole case. For "keg", one keg. A plain number, no $ sign.
- units_per_case: bottles or cans per case, only for format "case".
- quantity: how many are on hand or counted, if the list shows it.
- note: a few plain words when something is unclear (e.g. "only a menu price shown", "size not shown", "price per case or bottle?"). Empty otherwise.
Never invent a price or size you cannot see; use null and say so in note.`;

/** Bottle lists have no vendor or date; the same JSON shape keeps one cleaner and one review screen. */
export type BottleListInput =
  | { kind: 'file'; base64: string; mediaType: InvoiceMediaType }
  | { kind: 'text'; text: string };

/**
 * Reads one bottle list, or one part of a long spreadsheet (see splitIntoParts), with Claude.
 * A part is up to 80 rows, so maxTokens stays well under what fits in the time limit.
 */
export async function readBottleListWithAI(ai: Anthropic, input: BottleListInput, maxTokens = 12000): Promise<unknown> {
  const content =
    input.kind === 'text'
      ? [{ type: 'text' as const, text: `Here is the bottle list as spreadsheet text (CSV, one row per line):\n\n${input.text}` }]
      : [
          input.mediaType === 'application/pdf'
            ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: input.base64 } } as const)
            : ({ type: 'image', source: { type: 'base64', media_type: input.mediaType, data: input.base64 } } as const),
          { type: 'text' as const, text: 'Read this bottle list.' },
        ];
  const message = await ai.messages.create({
    model: process.env.INVOICE_AI_MODEL || DEFAULT_INVOICE_MODEL,
    max_tokens: maxTokens,
    system: BOTTLE_LIST_SYSTEM,
    output_config: { format: { type: 'json_schema', schema: INVOICE_SCHEMA } },
    messages: [{ role: 'user', content }],
  });
  return invoiceFromResponse(message as unknown as Parameters<typeof invoiceFromResponse>[0]);
}

const SALES_SYSTEM = `You read a bar or restaurant's POS sales report (a product mix or item sales report from Toast, Square, Clover, Lightspeed or similar) and list how many of each drink item sold. Then match each one to the bar's own drinks.

Rules:
- One entry per item sold. sold is the COUNT of items sold (the quantity or "qty sold" column), never a dollar amount. If only dollars are shown, skip the item.
- Skip food, merchandise, gift cards, category and group subtotals, grand totals, discounts, comps, taxes, tips, service charges, voids and refunds.
- Modifiers that are a whole drink choice (e.g. "Tito's" under "Vodka Soda") are their own item only when the report counts them separately.
- name: the item exactly as printed on the report.
- match: the key of the bar's drink this item clearly is, from the list below. Abbreviations and short names count ("OF" or "Old Fash" is the Old Fashioned; "Tito's" or "Titos Soda" is the Tito's pour when it's listed "on its own"). Use an empty string when it's not on the list or you're not sure. Never invent a key.
- note: a few plain words when something is unclear (e.g. "two drinks could match", "quantity hard to read"). Empty otherwise.
- from and to: the dates the report covers, as YYYY-MM-DD, when they're printed on it (a header like "11/15/2026 - 11/30/2026", "Date range" or "Business dates"). A one-day report has the same from and to. Empty strings when no dates are shown; never guess them from anything else.`;

const SALES_SCHEMA = {
  type: 'object',
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          sold: { type: 'number' },
          match: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['name', 'sold', 'match', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['from', 'to', 'lines'],
  additionalProperties: false,
} as const;

/** Reads one sales report, or one part of a long one, and matches its items to the bar's drinks. */
export async function readSalesWithAI(ai: Anthropic, input: BottleListInput, drinkList: string, maxTokens = 12000): Promise<unknown> {
  const listText = `The bar's drinks (key | name | kind):\n${drinkList || '(none yet)'}`;
  const content =
    input.kind === 'text'
      ? [{ type: 'text' as const, text: `${listText}\n\nThe sales report as spreadsheet text (CSV, one row per line):\n\n${input.text}` }]
      : [
          input.mediaType === 'application/pdf'
            ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: input.base64 } } as const)
            : ({ type: 'image', source: { type: 'base64', media_type: input.mediaType, data: input.base64 } } as const),
          { type: 'text' as const, text: `${listText}\n\nRead this sales report.` },
        ];
  const message = await ai.messages.create({
    model: process.env.INVOICE_AI_MODEL || DEFAULT_INVOICE_MODEL,
    max_tokens: maxTokens,
    system: SALES_SYSTEM,
    output_config: { format: { type: 'json_schema', schema: SALES_SCHEMA } },
    messages: [{ role: 'user', content }],
  });
  return invoiceFromResponse(message as unknown as Parameters<typeof invoiceFromResponse>[0]);
}

const VOICE_SYSTEM = `You turn a bartender's spoken inventory count into numbers. The text came from speech-to-text on a phone, so expect misheard words, missing punctuation and run-on sentences ("titos three and a half campari two"). Match each bottle to the bar's price list below.

Rules:
- One entry each time a bottle is counted. If the same bottle is counted twice (say, in the well and in back stock), give two entries; they are added up later.
- heard: the words for that bottle and its amount, as spoken (fix nothing).
- match: the id of the price-list bottle it clearly is, from the list. Brand nicknames and partial names count ("Tito's" or "titos" is Tito's Handmade Vodka, "BT" is Buffalo Trace, "Jameson" matches Jameson Irish Whiskey). Speech-to-text mistakes count when the bottle is obvious ("camp ari", "here's mark" for Maker's Mark). Use an empty string when it isn't on the list or two bottles could match; never invent an id.
- full: the number of full, unopened bottles, kegs or cases.
- open: for bottles and kegs, how full the open one is, as a decimal from 0 to 0.9 ("half" or "point five" = 0.5, "a quarter" = 0.25, "three quarters" = 0.75, "seven tenths" or "point seven" = 0.7, "nearly empty" = 0.1, "about a third" = 0.3). For a case counted as cases + loose units, open is the number of loose cans or bottles. 0 when there is no open one.
- "Three and a half" means full 3, open 0.5. "Two, and one at half" means full 2, open 0.5. "Empty", "none", "out" or "zero" means full 0, open 0.
- note: a few plain words when something is unclear (e.g. "two bottles could match", "amount unclear"). Empty otherwise.`;

const VOICE_SCHEMA = {
  type: 'object',
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          heard: { type: 'string' },
          match: { type: 'string' },
          full: { type: 'number' },
          open: { type: 'number' },
          note: { type: 'string' },
        },
        required: ['heard', 'match', 'full', 'open', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['lines'],
  additionalProperties: false,
} as const;

/** Reads a spoken count (already turned into text) and matches each bottle to the price list. */
export async function readVoiceCountWithAI(ai: Anthropic, transcript: string, itemList: string): Promise<unknown> {
  const message = await ai.messages.create({
    model: process.env.INVOICE_AI_MODEL || DEFAULT_INVOICE_MODEL,
    max_tokens: 12000,
    system: VOICE_SYSTEM,
    output_config: { format: { type: 'json_schema', schema: VOICE_SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `The bar's price list (id | name | type | size | how it's counted):\n${itemList || '(none yet)'}\n\nThe spoken count:\n\n${transcript}`,
          },
        ],
      },
    ],
  });
  return invoiceFromResponse(message as unknown as Parameters<typeof invoiceFromResponse>[0]);
}

export async function readInvoiceWithAI(
  ai: Anthropic,
  file: { base64: string; mediaType: InvoiceMediaType },
): Promise<unknown> {
  const source =
    file.mediaType === 'application/pdf'
      ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.base64 } } as const)
      : ({ type: 'image', source: { type: 'base64', media_type: file.mediaType, data: file.base64 } } as const);

  const message = await ai.messages.create({
    model: process.env.INVOICE_AI_MODEL || DEFAULT_INVOICE_MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { format: { type: 'json_schema', schema: INVOICE_SCHEMA } },
    messages: [{ role: 'user', content: [source, { type: 'text', text: 'Read this invoice.' }] }],
  });
  return invoiceFromResponse(message as unknown as Parameters<typeof invoiceFromResponse>[0]);
}

const COUNT_SHEET_SYSTEM = `You read a bar's existing inventory count: a spreadsheet, a PDF or a photo of a count sheet (from another app, a clipboard or an Excel file). List how much of each bottle is on hand, and match each one to the bar's price list below.

Rules:
- One entry per row that has a bottle and an amount on hand. Skip headers, category and grand totals, prices, values in dollars, par levels and order quantities.
- heard: the bottle's name as written on the sheet, with its size if one is given (e.g. "Titos 1L"). Just the name and size: no amounts, locations, prices or other columns, and no commas from the spreadsheet. Don't correct the spelling.
- match: the id of the price-list bottle it clearly is. Abbreviations and short names count ("BT" is Buffalo Trace, "Titos" is Tito's Handmade Vodka); a size on the sheet must not contradict the list. Use an empty string when it isn't on the list or two bottles could match; never invent an id.
- full and open: the amount on hand. A decimal like 3.5 or 3.50 bottles means full 3, open 0.5. Separate "full" and "partial" or "open" columns go to full and open. Partials written in tenths (".4", "4/10") or percent ("40%") mean open 0.4. For a case counted as cases + loose units, open is the number of loose cans or bottles. If the sheet only gives a weight or ml left in the open bottle, use full bottles only and say so in note.
- If the sheet counts the same bottle in two places (well and back stock), give two entries; they are added up later.
- date: the date the count was taken, as YYYY-MM-DD, when the sheet shows one. Empty string otherwise.
- note: a few plain words when something is unclear (e.g. "amount hard to read", "two bottles could match"). Empty otherwise.`;

const COUNT_SHEET_SCHEMA = {
  type: 'object',
  properties: {
    date: { type: 'string' },
    lines: VOICE_SCHEMA.properties.lines,
  },
  required: ['date', 'lines'],
  additionalProperties: false,
} as const;

/** Reads an existing inventory count (spreadsheet text, PDF or photo) and matches each bottle to the price list. */
export async function readCountSheetWithAI(ai: Anthropic, input: BottleListInput, itemList: string): Promise<unknown> {
  const list = { type: 'text' as const, text: `The bar's price list (id | name | type | size | how it's counted):\n${itemList || '(none yet)'}` };
  const content =
    input.kind === 'text'
      ? [list, { type: 'text' as const, text: `The inventory count, as spreadsheet text (CSV, one row per line):\n\n${input.text}` }]
      : [
          input.mediaType === 'application/pdf'
            ? ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: input.base64 } } as const)
            : ({ type: 'image', source: { type: 'base64', media_type: input.mediaType, data: input.base64 } } as const),
          list,
          { type: 'text' as const, text: 'Read this inventory count.' },
        ];
  const message = await ai.messages.create({
    model: process.env.INVOICE_AI_MODEL || DEFAULT_INVOICE_MODEL,
    max_tokens: 16000,
    system: COUNT_SHEET_SYSTEM,
    output_config: { format: { type: 'json_schema', schema: COUNT_SHEET_SCHEMA } },
    messages: [{ role: 'user', content }],
  });
  return invoiceFromResponse(message as unknown as Parameters<typeof invoiceFromResponse>[0]);
}
