/**
 * Built-in samples for Scan an invoice and Import bottle list, so a visitor can see the result
 * before making an account. Nothing here calls the AI or the database, and a sample is never saved.
 *
 * The invoice sample updates the same demo bar as the Inventory demo, with cocktails, so the
 * price-rise alerts have something real to show.
 */
import type { SavedCocktail } from './cocktails';
import { DEFAULT_TARGETS } from './costing';
import { DEMO_ITEMS } from './inventory-demo';
import type { InvoiceLine, InvoiceRead, SaveSummary } from './invoice';
import type { PriceItem } from './price-list';

export type SampleMode = 'invoice' | 'import';

/** A sample line can carry what the sheet said, to show how messy rows are read. */
export type SampleLine = InvoiceLine & { source?: string };

export interface Sample {
  mode: SampleMode;
  label: string;
  read: Omit<InvoiceRead, 'lines'> & { lines: SampleLine[] };
  /** The sample bar's price list before saving: what lines match and price rises are measured against. */
  before: PriceItem[];
  /** The sample bar's drinks, for the price-rise alerts. */
  cocktails: SavedCocktail[];
}

/** The demo bar, with menu prices on the bottles the invoice raises, so each shows as on target or over. */
const MENU_PRICES: Record<string, number> = { 'demo-buffalo-trace': 10, 'demo-campari': 9 };
function sampleBar(): PriceItem[] {
  return DEMO_ITEMS.map((i) => (MENU_PRICES[i.id] ? { ...i, menu_price: MENU_PRICES[i.id] } : { ...i }));
}

function line(
  id: string,
  name: string,
  category: InvoiceLine['category'],
  type: string,
  size_ml: number | null,
  cost: number | null,
  extra: Partial<SampleLine> = {},
): SampleLine {
  return {
    id,
    name,
    category,
    type,
    format: 'bottle',
    size_ml,
    units_per_case: null,
    cost,
    quantity: null,
    note: '',
    include: category !== 'other',
    ...extra,
  };
}

type Row = SavedCocktail['rows'][number];
const linked = (id: string, name: string, quantity: string, item: PriceItem): Row => ({
  id,
  name,
  quantity,
  unit: 'oz',
  price: String(item.cost),
  size: String(item.size_ml),
  buyUnit: 'ml',
  priceItemId: item.id,
});
const typed = (id: string, name: string, quantity: string, unit: Row['unit'], price: string, size: string, buyUnit: Row['buyUnit']): Row => ({
  id,
  name,
  quantity,
  unit,
  price,
  size,
  buyUnit,
});

function sampleCocktails(before: PriceItem[]): SavedCocktail[] {
  const bar = new Map(before.map((i) => [i.id, i]));
  const bourbon = bar.get('demo-buffalo-trace') as PriceItem;
  const campari = bar.get('demo-campari') as PriceItem;
  const gin = bar.get('demo-hendricks') as PriceItem;
  const target = String(DEFAULT_TARGETS.cocktail * 100);
  return [
    {
      id: 'sample-old-fashioned',
      name: 'Old Fashioned',
      sellPrice: '14.5',
      targetPct: target,
      rows: [
        linked('of-1', 'Buffalo Trace', '2', bourbon),
        typed('of-2', 'Demerara syrup (house)', '0.25', 'oz', '3.84', '32', 'oz'),
        typed('of-3', 'Angostura bitters', '2', 'dash', '0.025', '1', 'dash'),
        typed('of-4', 'Orange peel', '1', 'each', '0.15', '1', 'each'),
        typed('of-5', 'Luxardo cherry', '1', 'each', '20', '50', 'each'),
      ],
    },
    {
      id: 'sample-negroni',
      name: 'Negroni',
      sellPrice: '16',
      targetPct: '22',
      rows: [
        linked('ng-1', "Hendrick's Gin", '1', gin),
        linked('ng-2', 'Campari', '1', campari),
        typed('ng-3', 'Sweet vermouth', '1', 'oz', '34', '1000', 'ml'),
        typed('ng-4', 'Orange peel', '1', 'each', '0.15', '1', 'each'),
      ],
    },
    {
      id: 'sample-whiskey-sour',
      name: 'Whiskey Sour',
      sellPrice: '16',
      targetPct: target,
      rows: [
        linked('ws-1', 'Buffalo Trace', '2', bourbon),
        typed('ws-2', 'Lemon juice', '0.75', 'oz', '3.2', '32', 'oz'),
        typed('ws-3', 'Simple syrup', '0.75', 'oz', '2.4', '32', 'oz'),
      ],
    },
  ];
}

/** A distributor invoice for the demo bar: two price rises, one drop, two the same, a new bottle and a fee. */
function invoiceSample(): Sample {
  const before = sampleBar();
  return {
    mode: 'invoice',
    label: 'Sample invoice',
    read: {
      vendor: 'Gulf Coast Beverage Co.',
      invoiceDate: 'Sample invoice',
      lines: [
        line('sample-bt', 'Buffalo Trace', 'spirit', 'Bourbon', 750, 33.5, { quantity: 6 }),
        line('sample-campari', 'Campari', 'spirit', 'Liqueur', 1000, 36, { quantity: 2 }),
        line('sample-titos', "Tito's Handmade Vodka", 'spirit', 'Vodka', 1000, 24, { quantity: 6 }),
        line('sample-espolon', 'Espolòn Blanco', 'spirit', 'Tequila', 750, 23, { quantity: 4 }),
        line('sample-carpano', 'Carpano Antica Formula', 'wine', 'Vermouth', 1000, 34, { quantity: 2 }),
        line('sample-miller', 'Miller Lite', 'beer', 'Lager', 355, 28, { format: 'case', units_per_case: 24, quantity: 3 }),
        line('sample-fuel', 'Fuel surcharge', 'other', '', null, 4.95),
      ],
    },
    before,
    cocktails: sampleCocktails(before),
  };
}

/** A messy bar sheet, the way people really keep them: shorthand names, sizes in any unit, a case price. */
function importSample(): Sample {
  return {
    mode: 'import',
    label: 'Sample bottle list',
    read: {
      vendor: '',
      invoiceDate: '',
      lines: [
        line('sample-i-bt', 'Buffalo Trace', 'spirit', 'Bourbon', 750, 27.99, { source: 'BUFF TRACE 750 · 27.99' }),
        line('sample-i-titos', "Tito's Handmade Vodka", 'spirit', 'Vodka', 1000, 24, { source: 'titos 1L · $24' }),
        line('sample-i-hendricks', "Hendrick's Gin", 'spirit', 'Gin', 750, 34, { source: 'Hendricks gin .75 · 34' }),
        line('sample-i-espolon', 'Espolòn Blanco', 'spirit', 'Tequila', 750, 23.5, {
          source: 'Espolon Blanco · 23.50',
          note: 'No size on the sheet, so 750 ml was used.',
        }),
        line('sample-i-aperol', 'Aperol', 'spirit', 'Aperitivo', 1000, 26, { source: 'Aperol 1 Liter · 26' }),
        line('sample-i-jameson', 'Jameson Irish Whiskey', 'spirit', 'Irish Whiskey', 1750, 52, { source: 'Jameson 1.75 · 52' }),
        line('sample-i-cab', 'House Cabernet', 'wine', 'Red', 750, 12, {
          source: 'House Cab (cs 12) · 144',
          note: 'A case of 12 for $144, saved as $12.00 a bottle.',
        }),
        line('sample-i-modelo', 'Modelo Especial', 'beer', 'Lager', 58673.84, 180, { format: 'keg', source: 'Modelo 1/2 bbl · 180' }),
        line('sample-i-miller', 'Miller Lite', 'beer', 'Lager', 355, 28, { format: 'case', units_per_case: 24, source: 'Miller Lite 24pk cans · 28' }),
        line('sample-i-straws', 'Straws (box)', 'other', '', null, 14, { source: 'straws (box) · 14' }),
      ],
    },
    before: [],
    cocktails: [],
  };
}

/** A fresh copy each time, so edits in one try never show up in the next. */
export function sampleFor(mode: SampleMode): Sample {
  return mode === 'import' ? importSample() : invoiceSample();
}

/** The result line for a sample: what saving would have done, and that nothing was kept. */
export function sampleSummaryText(s: SaveSummary): string {
  const n = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (s.added) parts.push(n(s.added, 'new bottle'));
  if (s.updated) parts.push(n(s.updated, 'price update'));
  const what = parts.length ? parts.join(' and ') : 'Nothing to save';
  return `${what}. This was a sample, so nothing was saved.`;
}
