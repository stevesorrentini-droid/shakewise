import type { SupabaseClient } from '@supabase/supabase-js';
import { parseAmount } from './parse';
import { DEFAULT_TARGETS, type IngredientUnit, type PurchaseUnit } from './costing';
import { friendlyDbError } from './price-list';
import { cleanBatch, type BatchInfo } from './batches';
import { cleanPlans, type BatchPlan } from './batch-plan';

export interface IngredientRow {
  id: string;
  name: string;
  quantity: string;
  unit: IngredientUnit;
  price: string;
  size: string;
  buyUnit: PurchaseUnit;
  /** Set when the ingredient is linked to a bottle on the venue's price list. */
  priceItemId?: string;
  /** Set when the ingredient is one of the venue's house-made recipes (a syrup, infusion or batch). */
  batchId?: string;
}

/** How staff build it, for the printable spec sheet. Text as typed. */
export interface CocktailSpec {
  glass: string;
  ice: string;
  method: string;
  garnish: string;
  /** One step per line. */
  steps: string;
}

export const SPEC_FIELDS = ['glass', 'ice', 'method', 'garnish', 'steps'] as const;

/** Never trusts what's stored: anything that isn't text becomes empty, and lengths are capped. */
export function cleanSpec(raw: unknown): CocktailSpec {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  return { glass: text(r.glass, 60), ice: text(r.ice, 60), method: text(r.method, 60), garnish: text(r.garnish, 120), steps: text(r.steps, 1500) };
}

/** A cocktail as the builder keeps it: text fields exactly as typed. */
export interface SavedCocktail {
  id: string;
  name: string;
  rows: IngredientRow[];
  sellPrice: string;
  targetPct: string;
  /** Missing on cocktails made before spec sheets. */
  spec?: CocktailSpec;
  /** Set on a house-made recipe (syrup, infusion, batch): how much one batch makes. */
  batch?: BatchInfo;
  /** Batches of this cocktail for service (Batches tab): container, dilution, what's added at service. */
  batchPlans?: BatchPlan[];
  /** Which menu it's on in Menu check-up: signature (the default), classic (full menu only) or na (a mocktail). */
  menuSection?: CocktailMenu;
}

/** A random id in UUID format (the database's id column needs one). */
export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const h = hex.join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function ingredient(
  name: string,
  quantity: string,
  unit: IngredientUnit,
  price: string,
  size: string,
  buyUnit: PurchaseUnit,
): IngredientRow {
  return { id: newId(), name, quantity, unit, price, size, buyUnit };
}

/** Example spec with sample prices, so a first-time guest sees real math. */
export function exampleOldFashioned(): SavedCocktail {
  return {
    id: newId(),
    name: EXAMPLE_COCKTAIL_NAME,
    rows: [
      ingredient('Buffalo Trace', '2', 'oz', '28', '750', 'ml'),
      ingredient('Demerara syrup (house)', '0.25', 'oz', '3.84', '32', 'oz'),
      ingredient('Angostura bitters', '2', 'dash', '0.025', '1', 'dash'),
      ingredient('Orange peel', '1', 'each', '0.15', '1', 'each'),
      ingredient('Luxardo cherry', '1', 'each', '20', '50', 'each'),
    ],
    sellPrice: '14',
    targetPct: String(DEFAULT_TARGETS.cocktail * 100),
    spec: {
      glass: 'Rocks',
      ice: 'Large cube',
      method: 'Stirred',
      garnish: 'Orange peel, Luxardo cherry',
      steps: 'Add bourbon, syrup and bitters to a mixing glass with ice\nStir 30 seconds\nStrain over a large cube\nExpress the orange peel over the top; garnish',
    },
  };
}

export const EXAMPLE_COCKTAIL_NAME = 'Old Fashioned (example)';

/** What a cocktail says, ignoring ids and how numbers are written ("22" and "22.0" match). */
function fingerprint(c: SavedCocktail): string {
  const n = (t: string) => {
    const v = parseAmount(t);
    return v === null ? t.trim() : Math.round(v * 100) / 100;
  };
  return JSON.stringify([
    c.name.trim(),
    n(c.sellPrice),
    n(c.targetPct),
    c.rows.map((r) => [r.name.trim(), n(r.quantity), r.unit, n(r.price), n(r.size), r.buyUnit, r.priceItemId ?? null]),
    SPEC_FIELDS.map((f) => cleanSpec(c.spec)[f].trim()),
    // A batch planned for it makes it yours, so it's never tidied away with its batch.
    c.batchPlans?.length ?? 0,
    // Moving it to another menu makes it yours too.
    c.menuSection ?? 'signature',
  ]);
}

let exampleFingerprint: string | null = null;

/** The starter Old Fashioned, exactly as it came. Once you've changed anything in it, it's yours. */
export function isUntouchedExample(c: SavedCocktail): boolean {
  if (c.name.trim() !== EXAMPLE_COCKTAIL_NAME || c.batch) return false;
  exampleFingerprint ??= fingerprint(exampleOldFashioned());
  return fingerprint(c) === exampleFingerprint;
}

/** Your cocktails without the untouched example, once you have a cocktail of your own (a house-made syrup doesn't count). */
export function withoutExample(list: SavedCocktail[]): SavedCocktail[] {
  const mine = list.filter((c) => !isUntouchedExample(c));
  return mine.some((c) => !c.batch) ? mine : list;
}

/** A blank house-made recipe: one liquid row, makes 1 L. */
export function blankBatch(): SavedCocktail {
  return { ...blankCocktail(), name: 'New house-made', sellPrice: '', batch: { yieldAmount: '1', yieldUnit: 'L' } };
}

export function blankCocktail(): SavedCocktail {
  return {
    id: newId(),
    name: 'New cocktail',
    rows: [ingredient('', '', 'oz', '', '750', 'ml')],
    sellPrice: '',
    targetPct: String(DEFAULT_TARGETS.cocktail * 100),
    spec: cleanSpec({}),
  };
}

// ---------- This device (signed out) ----------

const STORAGE_KEY = 'shakewise.cocktails.v1';

export function loadLocalCocktails(): SavedCocktail[] {
  if (typeof window === 'undefined') return [exampleOldFashioned()];
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (Array.isArray(saved) && saved.length > 0) return saved as SavedCocktail[];
  } catch {
    // Storage blocked or damaged: start fresh rather than break the page.
  }
  return [exampleOldFashioned()];
}

export function saveLocalCocktails(list: SavedCocktail[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Private browsing can block storage. The calculator still works, it just won't remember.
  }
}

// ---------- The account (signed in) ----------

export interface CocktailRow {
  id: string;
  name: string;
  ingredients: IngredientRow[];
  sell_price: number | null;
  target_pct: number | null;
  spec?: CocktailSpec;
  batch?: BatchInfo | null;
  batch_plans?: BatchPlan[] | null;
  menu_section?: CocktailMenu | null;
}

/** Which menu a cocktail is on: signature (the default), classic (full menu only), or na (a mocktail). */
export type CocktailMenu = 'signature' | 'classic' | 'na';

export function cleanMenuSection(v: unknown): CocktailMenu | undefined {
  return v === 'classic' || v === 'na' || v === 'signature' ? v : undefined;
}

function numberOrNull(text: string, min: number, max: number): number | null {
  const n = parseAmount(text);
  return n !== null && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
}

/** Builder -> database. Text that isn't a valid number is stored as empty rather than rejected. */
export function toCocktailRow(c: SavedCocktail): CocktailRow {
  return {
    id: c.id,
    name: c.name.trim().slice(0, 120),
    ingredients: c.rows.slice(0, 60),
    sell_price: numberOrNull(c.sellPrice, 0, 100000),
    target_pct: numberOrNull(c.targetPct, 0.01, 99.99),
    spec: cleanSpec(c.spec),
    batch: c.batch ? (cleanBatch(c.batch) ?? null) : null,
    batch_plans: c.batchPlans?.length ? cleanPlans(c.batchPlans) : null,
    menu_section: cleanMenuSection(c.menuSection) ?? null,
  };
}

/** Database -> builder. */
export function fromCocktailRow(r: CocktailRow): SavedCocktail {
  return {
    id: r.id,
    name: r.name,
    rows: Array.isArray(r.ingredients) ? r.ingredients : [],
    sellPrice: r.sell_price === null ? '' : String(Number(r.sell_price)),
    targetPct: r.target_pct === null ? '' : String(Number(r.target_pct)),
    spec: cleanSpec(r.spec),
    ...(r.batch ? { batch: cleanBatch(r.batch) } : {}),
    ...(r.batch_plans ? { batchPlans: cleanPlans(r.batch_plans) } : {}),
    ...(cleanMenuSection(r.menu_section) ? { menuSection: cleanMenuSection(r.menu_section) } : {}),
  };
}

const COLUMNS = 'id, name, ingredients, sell_price, target_pct, spec, batch, batch_plans, menu_section';

/** One venue's cocktails and house-made recipes. */
export async function listAccountCocktails(db: SupabaseClient, venueId: string): Promise<SavedCocktail[]> {
  const { data, error } = await db.from('cocktails').select(COLUMNS).eq('venue_id', venueId).order('created_at');
  if (error) throw new Error(friendlyDbError(error.message));
  return (data ?? []).map((r) => fromCocktailRow(r as CocktailRow));
}

/** Adds or updates cocktails (matched by id). */
export async function saveAccountCocktails(db: SupabaseClient, list: SavedCocktail[], venueId: string): Promise<void> {
  if (list.length === 0) return;
  const rows = list.map((c) => ({ ...toCocktailRow(c), venue_id: venueId }));
  const { error } = await db.from('cocktails').upsert(rows, { onConflict: 'id' });
  if (error) throw new Error(friendlyDbError(error.message));
}

/** Sent when cocktails were saved from outside the cocktail screens (a price-rise fix). */
export const COCKTAILS_CHANGED_EVENT = 'shakewise:cocktails-changed';

export function announceCocktailsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(COCKTAILS_CHANGED_EVENT));
}

export async function deleteAccountCocktail(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('cocktails').delete().eq('id', id);
  if (error) throw new Error(friendlyDbError(error.message));
}

// ---------- Adding bottles to a spec ----------

/** A bottle chosen for a cocktail: from the venue's price list (linked) or an example. */
export interface BottleChoice {
  name: string;
  category: string;
  /** Cost of one unit (a bottle, a keg, or one can from a case) and that unit's size. */
  cost: number;
  sizeMl: number;
  /** Set for the venue's own bottles: the ingredient then follows price-list changes. */
  priceItemId?: string;
  /** Set for a house-made recipe: the ingredient then follows its batch cost. */
  batchId?: string;
}

/** A row nobody has typed into yet (a new cocktail starts with one). */
export function isBlankRow(r: IngredientRow): boolean {
  return !r.name.trim() && !r.quantity.trim() && !r.price.trim();
}

/** Fills a row from a bottle. Keeps an amount already typed; otherwise 1.5 oz of a spirit, 1 oz of anything else. */
export function fillFromBottle(r: IngredientRow, b: BottleChoice): IngredientRow {
  return {
    ...r,
    name: b.name,
    price: String(Math.round(b.cost * 10000) / 10000),
    size: String(b.sizeMl),
    buyUnit: 'ml',
    unit: r.unit === 'oz' || r.unit === 'ml' ? r.unit : 'oz',
    quantity: r.quantity.trim() ? r.quantity : b.category === 'spirit' ? '1.5' : '1',
    priceItemId: b.priceItemId,
    batchId: b.batchId,
  };
}

/** "+ Add a bottle": fills the last row if it's still blank, otherwise adds a new row. */
export function addBottleToRows(rows: IngredientRow[], b: BottleChoice): IngredientRow[] {
  const last = rows[rows.length - 1];
  if (last && isBlankRow(last)) return [...rows.slice(0, -1), fillFromBottle(last, b)];
  return [...rows, fillFromBottle(ingredient('', '', 'oz', '', '750', 'ml'), b)];
}
