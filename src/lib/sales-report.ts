/**
 * POS sales upload: a bar's product-mix report (Toast, Square, any POS) read by the AI into
 * "how many of each drink sold", matched to the drinks Shakewise knows, for Inventory variance.
 * Pure functions only; the AI call is in src/lib/server/invoice-ai.ts.
 */

/** A drink the report can be matched to: a cocktail, or a bottle poured on its own. */
export interface Drink {
  /** cocktail:<id> or item:<id>, as Inventory's sales use. */
  key: string;
  name: string;
  detail: string;
}

export interface SalesReportLine {
  id: string;
  /** As printed on the report. */
  name: string;
  /** Items sold (never dollars). */
  sold: number;
  /** The matched drink's key, or null when it isn't one of yours (or the AI wasn't sure). */
  match: string | null;
  note: string;
}

/** Drinks sent with a report, at most. */
export const MAX_DRINKS = 600;
/** Sales reads per account per day. */
export const DAILY_SALES_LIMIT = 10;
export const SALES_LOG_PREFIX = 'sales:';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Only drinks with a key in the right shape, a name, and no repeats. */
export function cleanDrinks(raw: unknown): Drink[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Drink[] = [];
  for (const d of raw.slice(0, MAX_DRINKS)) {
    const r = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
    const key = text(r.key, 80);
    const name = text(r.name, 120);
    if (!/^(cocktail|item):[A-Za-z0-9_-]{1,64}$/.test(key) || !name || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name, detail: text(r.detail, 80) });
  }
  return out;
}

/**
 * Never trusts the AI's shape: a match must be one of the drinks it was given, sold must be a
 * whole number of 1 or more (no dollars, no returns), and lines with no name are dropped.
 */
export function cleanSalesRead(raw: unknown, drinks: Drink[]): SalesReportLine[] {
  const keys = new Set(drinks.map((d) => d.key));
  const r = raw && typeof raw === 'object' ? (raw as { lines?: unknown }) : {};
  const lines = Array.isArray(r.lines) ? r.lines : [];
  const out: SalesReportLine[] = [];
  lines.slice(0, 2000).forEach((l, i) => {
    const line = l && typeof l === 'object' ? (l as Record<string, unknown>) : {};
    const name = text(line.name, 120);
    const sold = typeof line.sold === 'number' ? line.sold : Number(line.sold);
    if (!name || !Number.isFinite(sold) || sold < 1 || sold > 1_000_000) return;
    const match = typeof line.match === 'string' && keys.has(line.match) ? line.match : null;
    out.push({ id: `s${i}`, name, sold: Math.round(sold), match, note: text(line.note, 160) });
  });
  return out;
}

/** What goes into "Drinks sold": the matched lines, added up per drink. */
export function soldByDrink(lines: Pick<SalesReportLine, 'match' | 'sold'>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) {
    if (!l.match || !(l.sold > 0)) continue;
    out[l.match] = (out[l.match] ?? 0) + Math.round(l.sold);
  }
  return out;
}

/** "cocktail:abc | House Negroni | Cocktail", one per line, for the AI. */
export function drinksForPrompt(drinks: Drink[]): string {
  return drinks.map((d) => [d.key, d.name, d.detail].filter(Boolean).join(' | ')).join('\n');
}
