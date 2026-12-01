import type { Category } from './costing';

/**
 * Example bottles for the free calculator. Prices are EXAMPLES ONLY,
 * there so a guest can see the math right away. The screen tells people
 * to type their own invoice price.
 */
export interface SampleBottle {
  id: string;
  name: string;
  type: string;
  category: Extract<Category, 'spirit' | 'wine' | 'sake'>;
  sizeMl: number;
  cost: number;
}

export const SAMPLE_BOTTLES: SampleBottle[] = [
  { id: 'buffalo-trace', name: 'Buffalo Trace', type: 'Bourbon', category: 'spirit', sizeMl: 750, cost: 28 },
  { id: 'makers-mark', name: "Maker's Mark", type: 'Bourbon', category: 'spirit', sizeMl: 750, cost: 30 },
  { id: 'woodford-reserve', name: 'Woodford Reserve', type: 'Bourbon', category: 'spirit', sizeMl: 750, cost: 36 },
  { id: 'rittenhouse', name: 'Rittenhouse Rye', type: 'Rye', category: 'spirit', sizeMl: 750, cost: 27 },
  { id: 'jw-black', name: 'Johnnie Walker Black', type: 'Scotch', category: 'spirit', sizeMl: 750, cost: 38 },
  { id: 'espolon', name: 'Espolòn Blanco', type: 'Tequila', category: 'spirit', sizeMl: 750, cost: 24 },
  { id: 'casamigos', name: 'Casamigos Blanco', type: 'Tequila', category: 'spirit', sizeMl: 750, cost: 45 },
  { id: 'patron', name: 'Patrón Silver', type: 'Tequila', category: 'spirit', sizeMl: 750, cost: 40 },
  { id: 'don-julio', name: 'Don Julio Blanco', type: 'Tequila', category: 'spirit', sizeMl: 750, cost: 45 },
  { id: 'altos', name: 'Altos Plata', type: 'Tequila', category: 'spirit', sizeMl: 1000, cost: 28 },
  { id: 'vida', name: 'Del Maguey Vida', type: 'Mezcal', category: 'spirit', sizeMl: 750, cost: 34 },
  { id: 'titos', name: "Tito's", type: 'Vodka', category: 'spirit', sizeMl: 1000, cost: 24 },
  { id: 'grey-goose', name: 'Grey Goose', type: 'Vodka', category: 'spirit', sizeMl: 750, cost: 30 },
  { id: 'tanqueray', name: 'Tanqueray', type: 'Gin', category: 'spirit', sizeMl: 1000, cost: 30 },
  { id: 'hendricks', name: "Hendrick's", type: 'Gin', category: 'spirit', sizeMl: 750, cost: 34 },
  { id: 'bacardi', name: 'Bacardí Superior', type: 'Rum', category: 'spirit', sizeMl: 1000, cost: 15 },
  { id: 'house-cab', name: 'House Cabernet', type: 'Red', category: 'wine', sizeMl: 750, cost: 12 },
  { id: 'house-pinot', name: 'House Pinot Noir', type: 'Red', category: 'wine', sizeMl: 750, cost: 16 },
  { id: 'house-chard', name: 'House Chardonnay', type: 'White', category: 'wine', sizeMl: 750, cost: 11 },
  { id: 'house-sauv-blanc', name: 'House Sauvignon Blanc', type: 'White', category: 'wine', sizeMl: 750, cost: 10 },
  { id: 'house-rose', name: 'House Rosé', type: 'Rosé', category: 'wine', sizeMl: 750, cost: 12 },
  { id: 'house-prosecco', name: 'House Prosecco', type: 'Sparkling', category: 'wine', sizeMl: 750, cost: 11 },
  { id: 'junmai', name: 'House Junmai', type: 'Junmai', category: 'sake', sizeMl: 720, cost: 22 },
  { id: 'junmai-ginjo', name: 'House Junmai Ginjo', type: 'Ginjo', category: 'sake', sizeMl: 300, cost: 12 },
  { id: 'junmai-daiginjo', name: 'House Junmai Daiginjo', type: 'Daiginjo', category: 'sake', sizeMl: 720, cost: 45 },
  { id: 'nigori', name: 'House Nigori', type: 'Nigori', category: 'sake', sizeMl: 720, cost: 20 },
];

/** Usual pour size by category, in ounces. */
export const DEFAULT_POUR_OZ: Record<SampleBottle['category'], number> = {
  spirit: 1.5,
  wine: 5,
  sake: 3,
};

/** Matches name or type, ignoring case and accents ("patron" finds Patrón). */
export function searchBottles(query: string, bottles: SampleBottle[] = SAMPLE_BOTTLES): SampleBottle[] {
  const clean = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = clean(query.trim());
  if (!q) return bottles;
  return bottles.filter((b) => clean(b.name).includes(q) || clean(b.type).includes(q));
}

export type BottleCategory = SampleBottle['category'];

/** All example bottles in one category (spirits, wine or sake). */
export function bottlesIn(category: BottleCategory, bottles: SampleBottle[] = SAMPLE_BOTTLES): SampleBottle[] {
  return bottles.filter((b) => b.category === category);
}

/** The types in a list, in the order they first appear (e.g. Bourbon, Rye, Scotch, Tequila...). */
export function typesOf(bottles: SampleBottle[]): string[] {
  return [...new Set(bottles.map((b) => b.type))];
}

/** Bottles grouped under their type, keeping the list order. Empty groups are left out. */
export function groupByType(bottles: SampleBottle[]): { type: string; bottles: SampleBottle[] }[] {
  return typesOf(bottles).map((type) => ({ type, bottles: bottles.filter((b) => b.type === type) }));
}

/** True when a row still has an example bottle's made-up price (so the screen can say "enter yours"). */
export function hasExamplePrice(r: { name: string; price: string; size: string; priceItemId?: string }): boolean {
  if (r.priceItemId) return false;
  return SAMPLE_BOTTLES.some(
    (b) => b.name === r.name.trim() && Number(r.price) === b.cost && Number(r.size) === b.sizeMl,
  );
}
