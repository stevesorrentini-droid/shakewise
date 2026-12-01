/**
 * Invoice reading: turns what the AI read off a distributor invoice into price-list rows
 * you can review. Pure functions only, so every rule here is unit-tested.
 * The AI call itself lives in src/lib/server/invoice-ai.ts.
 */
import { ozToMl } from './costing';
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
  quantity: number | null;
  /** Anything the AI wasn't sure about, in plain words. */
  note: string;
  /** Ticked for saving. Starts unticked for non-drinks and lines missing a price or size. */
  include: boolean;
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

/** 750 / "750ml" / "1.75L" / "1.75 liter" / "12oz" / "1/2 bbl" -> millilitres. */
export function parseSizeMl(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 && v <= 70000 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase().replace(/,/g, '');
  const kegs: Record<string, number> = { '1/2 bbl': 58673.84, '1/4 bbl': 29336.92, '1/6 bbl': 19534.43 };
  for (const [k, ml] of Object.entries(kegs)) if (t.startsWith(k)) return ml;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(ml|l|liter|litre|liters|litres|oz|fl oz|cl)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] ?? 'ml';
  const ml = unit === 'ml' ? n : unit === 'cl' ? n * 10 : unit === 'oz' || unit === 'fl oz' ? ozToMl(n) : n * 1000;
  return ml > 0 && ml <= 70000 ? Math.round(ml * 100) / 100 : null;
}

const CATEGORIES = ['spirit', 'wine', 'sake', 'beer', 'other'] as const;

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

function positiveInt(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 500 ? n : null;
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

  if (category !== 'beer' && format !== 'bottle') {
    // Only beer is saved by the case or keg. Wine/spirits bought by the case: save the bottle price.
    if (format === 'case' && cost !== null && units) cost = Math.round((cost / units) * 10000) / 10000;
    format = 'bottle';
  }
  if (format === 'case' && !units) format = 'bottle';
  if (format !== 'case') units = null;

  const size = parseSizeMl(r.size_ml ?? r.size);
  const line: InvoiceLine = {
    id: lineId(),
    name,
    category,
    type: text(r.type, 60),
    format,
    size_ml: size,
    units_per_case: units,
    cost,
    quantity: parseMoney(r.quantity),
    note: text(r.note, 200),
    include: false,
  };
  line.include = category !== 'other' && cost !== null && size !== null;
  return line;
}

/** The whole read: vendor, date and every usable line. */
export function cleanInvoice(raw: unknown): InvoiceRead {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const lines = Array.isArray(r.lines) ? r.lines.map(cleanLine).filter((l): l is InvoiceLine => l !== null) : [];
  return { vendor: text(r.vendor, 120), invoiceDate: text(r.invoice_date, 40), lines };
}

/** "Buffalo Trace Bourbon 750ML" and "buffalo trace bourbon" compare equal. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b\d+(\.\d+)?\s*(ml|l|oz|cl)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** The saved bottle this line updates: same category, format and size, and the same (or contained) name. */
export function findMatch(line: InvoiceLine, items: PriceItem[]): PriceItem | null {
  if (line.category === 'other') return null;
  const key = nameKey(line.name);
  const candidates = items.filter(
    (i) =>
      i.category === line.category &&
      i.format === line.format &&
      (line.size_ml === null || Math.abs(i.size_ml - line.size_ml) < 1),
  );
  return (
    candidates.find((i) => nameKey(i.name) === key) ??
    candidates.find((i) => {
      const k = nameKey(i.name);
      return k.length >= 4 && (key.includes(k) || k.includes(key));
    }) ??
    null
  );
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
