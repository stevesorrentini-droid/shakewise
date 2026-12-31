import { cocktailCost, ingredientCost, unitCostFor, type Ingredient } from '@/lib/costing';

/** The example drink both articles cost. The prices are made up for the example, and the articles say so. */
export const MARGARITA: (Ingredient & { bought: string })[] = [
  { name: 'Tequila', quantity: 2, unit: 'oz', unitCost: unitCostFor(28, 750, 'ml', 'oz'), bought: '$28.00 for 750 ml' },
  { name: 'Orange liqueur', quantity: 0.75, unit: 'oz', unitCost: unitCostFor(34, 750, 'ml', 'oz'), bought: '$34.00 for 750 ml' },
  { name: 'Lime juice', quantity: 1, unit: 'oz', unitCost: unitCostFor(9, 32, 'oz', 'oz'), bought: '$9.00 for 32 oz' },
  { name: 'Agave syrup', quantity: 0.25, unit: 'oz', unitCost: unitCostFor(12, 32, 'oz', 'oz'), bought: '$12.00 for 32 oz' },
];

export const MARGARITA_COST = cocktailCost(MARGARITA);
export const lineCost = ingredientCost;
