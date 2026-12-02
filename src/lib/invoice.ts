/**
 * Invoice reading: turns what the AI read off a distributor invoice into price-list rows
 * you can review. Pure functions only, so every rule here is unit-tested.
 * The AI call itself lives in src/lib/server/invoice-ai.ts.
 */
import { KEG_OPTIONS } from './bottle-types';
import { formatMoney, ozToMl } from './costing';
import type { PriceCategory, PriceFormat, PriceItem, PriceItemInput } from './price-list';

/** Biggest file the app sends (Vercel accepts about 4.5 MB per request). */
export const MAX_INVOICE_BYTES = 4 * 1024 * 1024;
export const INVOICE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export type InvoiceMediaType = (typeof INVOICE_TYPES)[number];

/** One product line, ready to review. `cost` is per bottle, per case or per keg, matching `format`. */
export interface InvoiceLine {
  id: string;
  name: string;
  category: PriceCategory | 'other';
  type: string;
  format: PriceFormat;
  size_ml: number | null;
  units_per_case: number | null;
  cost: number | null;
  /** How many were delivered, in this line's buy unit: bottles, kegs or cases. */
  quantity: number | null;
  /** Anything the AI wasn't sure about, in plain words. */
  note: string;
  /** Ticked for saving. Starts unticked for non-drinks and lines missing a price or size. */
  include: boolean;
  /**
   * Which saved bottle this line updates, when you chose in the review: an id, or null for
   * "a new bottle". Undefined means Shakewise decides (see findMatch).
   */
  matchId?: string | null;
}

export interface InvoiceRead {
  vendor: string;
  invoiceDate: string;
  lines: InvoiceLine[];
}

/** "$1,234.50" / "26.5" / 26.5 -> 26.5; anything else -> null. */
export function parseMoney(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** Smallest real container: a 50 ml mini. Anything under 20 ml is a misread (1.75 meant litres). */
const MIN_SIZE_ML = 20;

/** 750 / "750ml" / "1.75L" / "1.75 liter" / "12oz" / "1/2 bbl" -> millilitres. */
export function parseSizeMl(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= MIN_SIZE_ML && v <= 70000 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase().replace(/,/g, '');
  const kegs: Record<string, number> = { '1/2 bbl': 58673.84, '1/4 bbl': 29336.92, '1/6 bbl': 19534.43 };
  for (const [k, ml] of Object.entries(kegs)) if (t.startsWith(k)) return ml;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(ml|l|liter|litre|liters|litres|oz|fl oz|cl)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] ?? 'ml';
  const ml = unit === 'ml' ? n : unit === 'cl' ? n * 10 : unit === 'oz' || unit === 'fl oz' ? ozToMl(n) : n * 1000;
  return ml >= MIN_SIZE_ML && ml <= 70000 ? Math.round(ml * 100) / 100 : null;
}

const CATEGORIES = ['spirit', 'wine', 'sake', 'beer', 'other'] as const;

/** Smallest keg (a 5 L mini keg). No can or bottle of beer is this big. */
const KEG_MIN_ML = 5000;

/** A keg size within 1% of a standard keg becomes exactly that keg, so it matches the keg buttons. */
export function snapKegSize(ml: number | null): number | null {
  if (ml === null) return null;
  const standard = KEG_OPTIONS.find((k) => Math.abs(k.ml - ml) / k.ml <= 0.01);
  return standard ? standard.ml : ml;
}

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

function positiveInt(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 500 ? n : null;
}

/** A credit or return: -28, "-28.00", "($28.00)". */
function isNegativePrice(v: unknown): boolean {
  if (typeof v === 'number') return v < 0;
  return typeof v === 'string' && /^\s*(-\s*\$?\s*[\d,.]*\d|\(\s*\$?\s*[\d,.]*\d\s*\))\s*$/.test(v);
}

let counter = 0;
const lineId = () => `line-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/**
 * Cleans one line from the AI. Never trusts its shape: wrong types become empty,
 * and anything that isn't beer is priced per bottle (a case of wine becomes its bottle price).
 */
export function cleanLine(raw: unknown): InvoiceLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = text(r.name, 120);
  if (!name) return null;

  const category = (CATEGORIES as readonly string[]).includes(r.category as string)
    ? (r.category as InvoiceLine['category'])
    : 'other';
  let format: PriceFormat = r.format === 'keg' || r.format === 'case' ? r.format : 'bottle';
  let cost = parseMoney(r.price);
  let units = positiveInt(r.units_per_case);
  const rawQuantity = parseMoney(r.quantity);
  let quantity = rawQuantity !== null && rawQuantity > 0 && rawQuantity <= 100000 ? rawQuantity : null;
  // Our own notes go after the AI's. Each one explains why a line needs a look.
  const notes = [text(r.note, 200)];
  let skip = false;

  if (isNegativePrice(r.price)) {
    notes.push('Credit or return. Not saved.');
    skip = true;
  } else if (cost === 0) {
    // Free goods and promos show as $0.00; saving that would make every drink using it look free.
    cost = null;
    notes.push('No charge (free goods or a promo). Not saved.');
    skip = true;
  }

  if (category !== 'beer' && format !== 'bottle') {
    // Only beer is saved by the case or keg. Wine/spirits bought by the case: save the bottle price.
    if (format === 'case' && cost !== null) {
      if (units) {
        cost = Math.round((cost / units) * 10000) / 10000;
        // 2 cases of 12 is 24 bottles received.
        if (quantity !== null) quantity *= units;
      } else {
        quantity = null;
        // A case price with no bottle count can't become a bottle price (it was saved 12x too high).
        notes.push(`${formatMoney(cost)} is the case price. Enter the price of one bottle.`);
        cost = null;
      }
    }
    format = 'bottle';
  }
  const rawSize = r.size_ml ?? r.size;
  let size = parseSizeMl(rawSize);

  // Beer of 5 L or more with no can count is a keg, whatever column it came from
  // (a bar's sheet with "Pack: 1/6 bbl" was read as a case and left unticked).
  if (category === 'beer' && size !== null && size >= KEG_MIN_ML && !(format === 'case' && units)) {
    format = 'keg';
  }
  if (format === 'keg') size = snapKegSize(size);

  if (format === 'case' && !units) {
    // Beer: keep the case price and ask for the count, instead of saving it as one can's price.
    notes.push('Enter how many cans or bottles are in the case.');
  }
  if (format !== 'case') units = null;

  if (size === null && format === 'keg') {
    notes.push('Pick the keg size: 1/2, 1/4 or 1/6 barrel.');
  } else if (size === null && rawSize !== null && rawSize !== undefined && rawSize !== '') {
    notes.push('Size unclear. Enter it in ml (1.75 L is 1750).');
  }

  const line: InvoiceLine = {
    id: lineId(),
    name,
    category,
    type: text(r.type, 60),
    format,
    size_ml: size,
    units_per_case: units,
    cost,
    quantity,
    note: notes.filter(Boolean).join(' '),
    include: false,
  };
  line.include =
    !skip && category !== 'other' && cost !== null && size !== null && (format !== 'case' || units !== null);
  return line;
}

/** The whole read: vendor, date and every usable line. */
export function cleanInvoice(raw: unknown): InvoiceRead {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const lines = Array.isArray(r.lines) ? r.lines.map(cleanLine).filter((l): l is InvoiceLine => l !== null) : [];
  // The same bottle twice (e.g. two price breaks): tick only the first, or the second save
  // would collide with the first.
  const first = new Map<string, number>();
  lines.forEach((line, i) => {
    if (!line.include) return;
    const key = `${line.category}|${line.format}|${Math.round(line.size_ml ?? 0)}|${nameKey(line.name)}`;
    const earlier = first.get(key);
    if (earlier === undefined) {
      first.set(key, i);
      return;
    }
    line.include = false;
    line.note = [line.note, `Same bottle as line ${earlier + 1}; only one is saved. Tick this one instead to use its price.`]
      .filter(Boolean)
      .join(' ');
  });
  return { vendor: text(r.vendor, 120), invoiceDate: text(r.invoice_date, 40), lines };
}

/**
 * "Buffalo Trace Bourbon 750ML" and "buffalo trace bourbon" compare equal, and so do "Maker's Mark"
 * and "Makers Mark" (the AI adds or drops apostrophes between reads, which saved a bottle twice).
 */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['‘’`´]/g, '')
    .replace(/\b\d+(\.\d+)?\s*(ml|l|oz|cl)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface MatchCandidate {
  item: PriceItem;
  /** Same name. Otherwise one name contains the other ("Tito's" in "Tito's Handmade Vodka"). */
  exact: boolean;
}

/** The saved bottle this line looks like: same category, format and size, and the same (or contained) name. */
export function matchCandidate(line: InvoiceLine, items: PriceItem[]): MatchCandidate | null {
  if (line.category === 'other') return null;
  const key = nameKey(line.name);
  const candidates = items.filter(
    (i) =>
      i.category === line.category &&
      i.format === line.format &&
      (line.size_ml === null || Math.abs(i.size_ml - line.size_ml) < 1),
  );
  const exact = candidates.find((i) => nameKey(i.name) === key);
  if (exact) return { item: exact, exact: true };
  const similar = candidates.find((i) => {
    const k = nameKey(i.name);
    return k.length >= 4 && (key.includes(k) || k.includes(key));
  });
  return similar ? { item: similar, exact: false } : null;
}

/** A similar name is only trusted when the price moved less than this. */
const SIMILAR_NAME_MAX_CHANGE = 0.25;

/**
 * The saved bottle this line updates. Your choice in the review wins. Otherwise: the same name,
 * or a similar name at a similar price. "Jameson Black Barrel" at $38 is not your "Jameson" at
 * $27 (it used to overwrite it); "Tito's Handmade Vodka" at $21 is your "Tito's" at $20.
 */
export function findMatch(line: InvoiceLine, items: PriceItem[]): PriceItem | null {
  if (line.category === 'other') return null;
  if (line.matchId !== undefined) return line.matchId === null ? null : (items.find((i) => i.id === line.matchId) ?? null);
  const candidate = matchCandidate(line, items);
  if (!candidate) return null;
  if (candidate.exact) return candidate.item;
  if (line.cost === null || candidate.item.cost <= 0) return null;
  const change = Math.abs(line.cost - candidate.item.cost) / candidate.item.cost;
  return change <= SIMILAR_NAME_MAX_CHANGE ? candidate.item : null;
}

/**
 * What gets saved. A match keeps its id, name, type, menu price and pour (only the cost and size change);
 * a new line becomes a new bottle.
 */
export function toPriceItemInput(line: InvoiceLine, match: PriceItem | null): PriceItemInput {
  const base = {
    category: line.category as PriceCategory,
    format: line.format,
    size_ml: line.size_ml ?? 0,
    cost: line.cost ?? -1,
    units_per_case: line.format === 'case' ? line.units_per_case : null,
  };
  if (match) return { ...match, ...base, type: match.type || line.type };
  return { ...base, name: line.name, type: line.type };
}

export interface SaveSummary {
  added: number;
  updated: number;
  failed: number;
}

export function summaryText(s: SaveSummary): string {
  const parts = [];
  if (s.added) parts.push(`${s.added} new`);
  if (s.updated) parts.push(`${s.updated} price update${s.updated === 1 ? '' : 's'}`);
  const saved = s.added + s.updated;
  const head = `Saved ${saved} to your price list${parts.length ? `: ${parts.join(', ')}` : ''}.`;
  return s.failed ? `${head} ${s.failed} couldn't be saved; fix them and save again.` : head;
}
