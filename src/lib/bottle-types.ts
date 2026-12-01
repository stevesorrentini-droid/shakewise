import { KEG_SIZES_OZ, ozToMl } from './costing';
import type { PriceCategory } from './price-list';

/** Suggested types for the "Add a bottle" form. People can always type their own. */
export const SUGGESTED_TYPES: Record<PriceCategory, string[]> = {
  spirit: [
    'Bourbon', 'Rye', 'Scotch', 'Irish Whiskey', 'Japanese Whisky', 'Tequila', 'Mezcal', 'Vodka', 'Gin',
    'Rum', 'Brandy & Cognac', 'Liqueur', 'Amaro', 'Vermouth & Aperitif',
  ],
  wine: ['Red', 'White', 'Rosé', 'Sparkling', 'Orange', 'Dessert', 'Port & Sherry'],
  sake: ['Junmai', 'Ginjo', 'Daiginjo', 'Honjozo', 'Nigori', 'Sparkling Sake'],
  beer: ['Lager', 'Pilsner', 'IPA', 'Pale Ale', 'Stout & Porter', 'Wheat', 'Sour', 'Cider', 'Hard Seltzer'],
};

export const CATEGORY_LABELS: Record<PriceCategory, string> = {
  spirit: 'Spirits',
  wine: 'Wine',
  sake: 'Sake',
  beer: 'Beer',
};

/** Common bottle sizes in ml. */
export const BOTTLE_SIZES_ML = [50, 187, 300, 375, 500, 720, 750, 1000, 1500, 1750, 1800];

/** Common can and bottle sizes for beer sold by the case. */
export const BEER_UNIT_SIZES = [
  { label: '12 oz can or bottle', ml: 355 },
  { label: '16 oz can', ml: 473 },
  { label: '19.2 oz can', ml: 568 },
  { label: '22 oz bottle', ml: 650 },
  { label: '750 ml bottle', ml: 750 },
];

export const KEG_OPTIONS = [
  { key: 'halfBarrel', label: '1/2 barrel (15.5 gal)', ml: ozToMl(KEG_SIZES_OZ.halfBarrel) },
  { key: 'quarterBarrel', label: '1/4 barrel (7.75 gal)', ml: ozToMl(KEG_SIZES_OZ.quarterBarrel) },
  { key: 'sixthBarrel', label: '1/6 barrel (5.16 gal)', ml: ozToMl(KEG_SIZES_OZ.sixthBarrel) },
] as const;

export function sizeLabel(ml: number): string {
  if (ml >= 10000) return `${Math.round(ml / 3785.41 * 100) / 100} gal`;
  return ml >= 1000 ? `${ml / 1000} L` : `${ml} ml`;
}
