/**
 * Menu check-up: every drink on the menu, its cost %, and the price that fixes it.
 * Pure functions (no React, no database) so the math is unit-tested on its own.
 */
import {
  costPct,
  costPerOz,
  DEFAULT_TARGETS,
  isValidTarget,
  kegCostPerOz,
  mlToOz,
  suggestedPrice,
  targetStatus,
  type Category,
} from './costing';
import { unitPriceOf, type PriceCategory, type PriceItem } from './price-list';
import { parseAmount } from './parse';
import type { CocktailMenu, IngredientRow, SavedCocktail } from './cocktails';
import { costOfRow, linkedRow, type BatchCost } from './batches';

export type MenuStatus = 'over' | 'on' | 'no_price' | 'no_cost';

/** The lists Menu check-up is split into. Everything is on the full menu; each drink is on at most one other. */
export type MenuList = 'full' | 'signature' | 'wine' | 'beer' | 'na';

export const MENU_LISTS: { key: MenuList; label: string }[] = [
  { key: 'full', label: 'Full menu' },
  { key: 'signature', label: 'Signature cocktails' },
  { key: 'wine', label: 'Wine list' },
  { key: 'beer', label: 'Beer list' },
  { key: 'na', label: 'N/A' },
];

export const COCKTAIL_MENUS: { key: CocktailMenu; label: string }[] = [
  { key: 'signature', label: 'Signature cocktail' },
  { key: 'classic', label: 'Full menu only' },
  { key: 'na', label: 'N/A (mocktail)' },
];

export interface MenuLine {
  /** cocktail:<id> or item:<id> */
  key: string;
  source: 'cocktail' | 'price_list';
  id: string;
  kind: Category;
  name: string;
  /** e.g. "Bourbon · 1.5 oz pour" */
  detail: string;
  cost: number | null;
  menuPrice: number | null;
  /** Target cost as a fraction, e.g. 0.2 */
  target: number;
  /** True when the cocktail's own target is missing or not 1-99%, so the category default is used. */
  targetDefaulted?: boolean;
  pct: number | null;
  status: MenuStatus;
  /** Lowest price that hits the target (rounded up to $0.25). */
  suggested: number | null;
  /** How much more each sale brings in at the suggested price (over-target lines only). */
  gain: number | null;
  /** The list it's on besides the full menu (none for spirits by the pour and full-menu-only cocktails). */
  list?: Exclude<MenuList, 'full'>;
  /** Cocktails: which menu it was put on. */
  menuSection?: CocktailMenu;
  /** Bottles: marked as N/A beer, wine or spirits. */
  nonAlcoholic?: boolean;
}

/** Which list a cocktail or bottle goes on besides the full menu. Sake goes with the wine. */
export function listOf(line: Pick<MenuLine, 'source' | 'kind' | 'menuSection' | 'nonAlcoholic'>): MenuLine['list'] {
  if (line.source === 'cocktail') {
    const section = line.menuSection ?? 'signature';
    return section === 'classic' ? undefined : section;
  }
  if (line.nonAlcoholic) return 'na';
  if (line.kind === 'wine' || line.kind === 'sake') return 'wine';
  if (line.kind === 'beer') return 'beer';
  return undefined;
}

/** The drinks on one list, in the order given. */
export function linesOn(lines: MenuLine[], list: MenuList): MenuLine[] {
  return list === 'full' ? lines : lines.filter((l) => listOf(l) === list);
}

/** The usual pour when none is saved. Beer in cans or bottles is sold one at a time (no pour). */
export const DEFAULT_MENU_POUR_OZ: Record<PriceCategory, number> = { spirit: 1.5, wine: 5, sake: 3, beer: 16 };

const num = (s: string): number | null => parseAmount(s);

/** A line's cost %, status and fix, from its cost, menu price and target. */
export function finish(
  base: Omit<MenuLine, 'pct' | 'status' | 'suggested' | 'gain'>,
): MenuLine {
  const { cost, menuPrice, target } = base;
  if (cost === null) return { ...base, pct: null, status: 'no_cost', suggested: null, gain: null };
  const suggested = suggestedPrice(cost, target);
  if (menuPrice === null || menuPrice <= 0) return { ...base, pct: null, status: 'no_price', suggested, gain: null };
  const pct = costPct(cost, menuPrice);
  const over = targetStatus(pct, target) === 'Over target';
  return { ...base, pct, status: over ? 'over' : 'on', suggested, gain: over ? suggested - menuPrice : null };
}

/** Cost of one cocktail ingredient row, using the price list for linked bottles and house-made recipes. Null if incomplete. */
export function rowCost(r: IngredientRow, byId: Map<string, PriceItem>, batches: Map<string, BatchCost> = new Map()): number | null {
  return costOfRow(linkedRow(r, byId, batches));
}

export function cocktailLine(
  c: SavedCocktail,
  byId: Map<string, PriceItem> = new Map(),
  batches: Map<string, BatchCost> = new Map(),
): MenuLine {
  const costs = c.rows.map((r) => rowCost(r, byId, batches));
  const cost = costs.length > 0 && costs.every((x) => x !== null) ? costs.reduce((a, b) => a + (b as number), 0) : null;
  const targetPct = num(c.targetPct);
  const ownTarget = targetPct === null ? null : targetPct / 100;
  const targetOk = ownTarget !== null && isValidTarget(ownTarget);
  const menuSection = c.menuSection ?? 'signature';
  const line = finish({
    key: `cocktail:${c.id}`,
    source: 'cocktail',
    id: c.id,
    kind: 'cocktail',
    name: c.name.trim() || 'Untitled cocktail',
    detail: `Cocktail · ${c.rows.length} ingredient${c.rows.length === 1 ? '' : 's'}`,
    cost,
    menuPrice: num(c.sellPrice),
    target: targetOk ? (ownTarget as number) : DEFAULT_TARGETS.cocktail,
    targetDefaulted: !targetOk,
    menuSection,
  });
  return { ...line, list: listOf(line) };
}

/** True for beer sold one can or bottle at a time (no pour size). */
export function soldByTheUnit(item: Pick<PriceItem, 'category' | 'format'>): boolean {
  return item.category === 'beer' && item.format !== 'keg';
}

export function pourOf(item: Pick<PriceItem, 'category' | 'pour_oz'>): number {
  return item.pour_oz && item.pour_oz > 0 ? item.pour_oz : DEFAULT_MENU_POUR_OZ[item.category];
}

/** Cost of what one menu sale pours: a pour, a draft, or one can/bottle of beer. */
export function servingCost(item: PriceItem): number | null {
  try {
    if (soldByTheUnit(item)) return unitPriceOf(item).cost;
    const pour = pourOf(item);
    if (item.format === 'keg') return kegCostPerOz(item.cost, mlToOz(item.size_ml)) * pour;
    return costPerOz(item.cost, item.size_ml) * pour;
  } catch {
    return null;
  }
}

const SERVING_LABEL: Record<PriceCategory, string> = { spirit: 'pour', wine: 'glass', sake: 'pour', beer: 'draft' };

export function priceItemLine(item: PriceItem): MenuLine {
  const serving = soldByTheUnit(item)
    ? item.format === 'case'
      ? 'per can or bottle'
      : 'per bottle'
    : `${pourOf(item)} oz ${SERVING_LABEL[item.category]}`;
  const line = finish({
    key: `item:${item.id}`,
    source: 'price_list',
    id: item.id,
    kind: item.category,
    name: item.name,
    detail: [item.type, serving].filter(Boolean).join(' · '),
    cost: servingCost(item),
    menuPrice: item.menu_price ?? null,
    target: DEFAULT_TARGETS[item.category],
    nonAlcoholic: item.non_alcoholic === true,
  });
  return { ...line, list: listOf(line) };
}

const STATUS_ORDER: Record<MenuStatus, number> = { over: 0, on: 1, no_price: 2, no_cost: 3 };

/** Worst first: over target (highest cost % first), then on target, then lines missing a price or cost. */
export function sortLines(lines: MenuLine[]): MenuLine[] {
  return [...lines].sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (b.pct ?? 0) - (a.pct ?? 0) ||
      a.name.localeCompare(b.name),
  );
}

export interface MenuSummary {
  total: number;
  /** Lines with both a cost and a menu price. */
  checked: number;
  over: number;
  needsPrice: number;
  /** Total cost ÷ total menu price of the checked lines (one of each sold). Null when nothing is checked. */
  overallPct: number | null;
  /** Extra per round (one of each over-target drink) at the suggested prices. */
  gainPerRound: number;
}

export function summarize(lines: MenuLine[]): MenuSummary {
  const checked = lines.filter((l) => l.status === 'over' || l.status === 'on');
  const cost = checked.reduce((s, l) => s + (l.cost as number), 0);
  const sales = checked.reduce((s, l) => s + (l.menuPrice as number), 0);
  return {
    total: lines.length,
    checked: checked.length,
    over: lines.filter((l) => l.status === 'over').length,
    needsPrice: lines.filter((l) => l.status === 'no_price').length,
    overallPct: sales > 0 ? cost / sales : null,
    gainPerRound: lines.reduce((s, l) => s + (l.gain ?? 0), 0),
  };
}
