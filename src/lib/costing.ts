/**
 * Shakewise costing engine
 * ------------------------
 * Pure math, no screens and no AI. Every price in the app comes from here,
 * so every function is covered by tests in tests/unit/costing.spec.ts.
 *
 * Money values are kept unrounded inside the engine and only rounded
 * when shown to a person (formatMoney / formatPct). Rounding early is
 * how a $1.656 pour turns into a wrong suggested price.
 */

// ---------- Units ----------

/** Millilitres in one US fluid ounce. */
export const ML_PER_OZ = 29.5735;

/** Ounces in one US gallon (used for kegs). */
export const OZ_PER_GALLON = 128;

/** Common container sizes in millilitres. */
export const BOTTLE_SIZES_ML = {
  liter: 1000,
  fifth: 750,
  sakeSmall: 300,
  sakeStandard: 720,
  sakeLarge: 1800,
  magnum: 1500,
} as const;

/** US keg sizes in ounces (half barrel = 15.5 gal, quarter = 7.75 gal, sixth = 5.16 gal). */
export const KEG_SIZES_OZ = {
  halfBarrel: 15.5 * OZ_PER_GALLON,
  quarterBarrel: 7.75 * OZ_PER_GALLON,
  sixthBarrel: 5.16 * OZ_PER_GALLON,
} as const;

export function mlToOz(ml: number): number {
  return ml / ML_PER_OZ;
}

export function ozToMl(oz: number): number {
  return oz * ML_PER_OZ;
}

// ---------- Categories and targets ----------

export type Category = 'cocktail' | 'spirit' | 'beer' | 'wine' | 'sake';

/**
 * Starting target cost % per category. These are editable placeholders,
 * to be confirmed against real menus before launch.
 */
export const DEFAULT_TARGETS: Record<Category, number> = {
  cocktail: 0.2,
  spirit: 0.2,
  beer: 0.25,
  wine: 0.3,
  sake: 0.3,
};

// ---------- Errors ----------

/** Thrown when an input can't be costed. The message is shown to the operator. */
export class CostingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CostingError';
  }
}

function assertNotNegative(value: number, message: string): void {
  if (!Number.isFinite(value) || value < 0) throw new CostingError(message);
}

function assertPositive(value: number, message: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new CostingError(message);
}

function assertWaste(wastePct: number): void {
  if (!Number.isFinite(wastePct) || wastePct < 0 || wastePct >= 1) {
    throw new CostingError('Waste must be between 0% and 99%.');
  }
}

// ---------- Containers (spirits, wine, sake, kegs) ----------

/**
 * Usable ounces in a container after waste (spillage, foam, line loss).
 * wastePct is a fraction: 0.1 means 10% lost.
 */
export function usableOz(sizeOz: number, wastePct = 0): number {
  assertPositive(sizeOz, 'Container size must be more than zero.');
  assertWaste(wastePct);
  return sizeOz * (1 - wastePct);
}

/** Cost of one usable ounce from a bottle priced by size in ml. */
export function costPerOz(bottleCost: number, bottleSizeMl: number, wastePct = 0): number {
  assertNotNegative(bottleCost, "Bottle cost can't be negative.");
  assertPositive(bottleSizeMl, 'Bottle size must be more than zero.');
  return bottleCost / usableOz(mlToOz(bottleSizeMl), wastePct);
}

/** Cost of one usable ounce from a keg priced by size in ounces. */
export function kegCostPerOz(kegCost: number, kegSizeOz: number, wastePct = 0): number {
  assertNotNegative(kegCost, "Keg cost can't be negative.");
  return kegCost / usableOz(kegSizeOz, wastePct);
}

/** Cost of a single pour. */
export function pourCost(costPerOunce: number, pourOz: number): number {
  assertNotNegative(costPerOunce, "Cost per ounce can't be negative.");
  assertPositive(pourOz, 'Pour size must be more than zero.');
  return costPerOunce * pourOz;
}

/** Full pours you get from a container (partial pours don't count). */
export function poursPerContainer(sizeOz: number, pourOz: number, wastePct = 0): number {
  assertPositive(pourOz, 'Pour size must be more than zero.');
  // The small nudge stops 16.999999 from being counted as 16 because of float math.
  return Math.floor(usableOz(sizeOz, wastePct) / pourOz + 1e-9);
}

/** Cost of one bottle or can when bought by the case. */
export function unitCostFromCase(caseCost: number, unitsPerCase: number): number {
  assertNotNegative(caseCost, "Case cost can't be negative.");
  assertPositive(unitsPerCase, 'Units per case must be more than zero.');
  return caseCost / unitsPerCase;
}

// ---------- Cocktails ----------

export type IngredientUnit = 'oz' | 'ml' | 'dash' | 'each';

export interface Ingredient {
  name: string;
  quantity: number;
  unit: IngredientUnit;
  /** Cost of ONE unit: per oz, per ml, per dash, or per item. */
  unitCost: number;
}

/** How an ingredient is bought: by volume (ml, oz, L) or by count (dash, each). */
export type PurchaseUnit = 'ml' | 'oz' | 'L' | 'dash' | 'each';

const ML_PER_PURCHASE_UNIT: Partial<Record<PurchaseUnit, number>> = {
  ml: 1,
  oz: ML_PER_OZ,
  L: 1000,
};

/**
 * Cost of one recipe unit from how the item is bought.
 * Example: $28 for 750 ml, used in oz -> cost per oz.
 * Example: $20 for 50 cherries, used each -> $0.40 each.
 */
export function unitCostFor(
  purchaseCost: number,
  purchaseSize: number,
  purchaseUnit: PurchaseUnit,
  useUnit: IngredientUnit,
): number {
  assertNotNegative(purchaseCost, "Price can't be negative.");
  assertPositive(purchaseSize, 'Size must be more than zero.');
  if (useUnit === 'oz' || useUnit === 'ml') {
    const mlPerUnit = ML_PER_PURCHASE_UNIT[purchaseUnit];
    if (mlPerUnit === undefined) {
      throw new CostingError(`Can't turn ${purchaseUnit} into ${useUnit}. Buy it by ml, oz or L.`);
    }
    const costPerMl = purchaseCost / (purchaseSize * mlPerUnit);
    return useUnit === 'ml' ? costPerMl : costPerMl * ML_PER_OZ;
  }
  if (purchaseUnit !== useUnit) {
    throw new CostingError(`Can't turn ${purchaseUnit} into ${useUnit}. Use the same unit for both.`);
  }
  return purchaseCost / purchaseSize;
}

export function ingredientCost(ingredient: Ingredient): number {
  assertNotNegative(ingredient.quantity, `${ingredient.name}: quantity can't be negative.`);
  assertNotNegative(ingredient.unitCost, `${ingredient.name}: cost can't be negative.`);
  return ingredient.quantity * ingredient.unitCost;
}

/** Total cost of a cocktail spec (one serving). */
export function cocktailCost(ingredients: Ingredient[]): number {
  if (ingredients.length === 0) throw new CostingError('Add at least one ingredient.');
  return ingredients.reduce((total, ing) => total + ingredientCost(ing), 0);
}

// ---------- Pricing ----------

export type TargetStatus = 'On target' | 'Over target';

/** Pour cost % as a fraction: 0.138 means 13.8%. */
export function costPct(cost: number, sellPrice: number): number {
  assertNotNegative(cost, "Cost can't be negative.");
  assertPositive(sellPrice, 'Sell price must be more than zero.');
  return cost / sellPrice;
}

/** On target when the cost % is at or under the target. */
export function targetStatus(pct: number, target: number): TargetStatus {
  return pct <= target + 1e-9 ? 'On target' : 'Over target';
}

/** Target cost % as a fraction: 1% to 99%, both ends included (what the error message promises). */
export function isValidTarget(target: number): boolean {
  return Number.isFinite(target) && target >= 0.01 - 1e-9 && target <= 0.99 + 1e-9;
}

/** A target for labels: "20%", "18.5%" (never rounded to a whole number that isn't the real target). */
export function formatTarget(target: number): string {
  return `${Number((target * 100).toFixed(1))}%`;
}

/**
 * Lowest menu price that hits the target cost %, rounded UP to the next
 * step (25 cents by default) so the drink never lands over target.
 */
export function suggestedPrice(cost: number, target: number, roundTo = 0.25): number {
  assertNotNegative(cost, "Cost can't be negative.");
  if (!isValidTarget(target)) throw new CostingError('Target must be between 1% and 99%.');
  assertPositive(roundTo, 'Rounding step must be more than zero.');
  const steps = Math.ceil(Number((cost / target / roundTo).toFixed(6)));
  return Number((steps * roundTo).toFixed(2));
}

export interface PriceCheck {
  cost: number;
  pct: number | null;
  status: TargetStatus | null;
  suggested: number;
}

/** Everything the screen needs for one drink. Sell price is optional. */
export function priceCheck(cost: number, target: number, sellPrice?: number): PriceCheck {
  const suggested = suggestedPrice(cost, target);
  if (sellPrice === undefined) return { cost, pct: null, status: null, suggested };
  const pct = costPct(cost, sellPrice);
  return { cost, pct, status: targetStatus(pct, target), suggested };
}

// ---------- Display ----------

/** $27.00 and $2,642.00; a negative amount reads −$2.64 (never "$-2.64"), and −0.001 rounds to $0.00. */
export function formatMoney(value: number): string {
  const cents = Math.round(value * 100);
  const text = (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cents < 0 ? `−$${text}` : `$${text}`;
}

export function formatPct(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`;
}

/**
 * A cost % shown next to its target. Within 0.1 point of the target it shows two decimals,
 * so 20.04% never reads as "20.0%" beside an "Over target" label.
 */
export function formatPctVsTarget(fraction: number, target: number): string {
  return Math.abs(fraction - target) < 0.001 ? `${(fraction * 100).toFixed(2)}%` : formatPct(fraction);
}
