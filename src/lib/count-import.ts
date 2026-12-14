import { VOICE_LOG_PREFIX } from './voice-count';

/**
 * Uploading a count the bar already has (src/app/api/inventory/import): the bottles and amounts
 * are read and matched like a voice count, then open on the count sheet to check and save.
 */

/** Logged like a voice count, so both share one daily limit. */
export const COUNT_IMPORT_LOG = `${VOICE_LOG_PREFIX}sheet-`;

/** Spreadsheet text sent for one count (about 2,000 rows). */
export const MAX_COUNT_SHEET_TEXT = 200_000;

/**
 * One count from the reads of a long sheet's parts (see splitIntoParts): every part's lines in
 * order, and the date from the first part that has one.
 */
export function mergeCountReads(reads: unknown[]): { date: string; lines: unknown[] } {
  const lines: unknown[] = [];
  let date = '';
  for (const read of reads) {
    const r = read && typeof read === 'object' ? (read as { date?: unknown; lines?: unknown }) : {};
    if (Array.isArray(r.lines)) lines.push(...r.lines);
    if (!date && typeof r.date === 'string') date = r.date;
  }
  return { date, lines };
}

/**
 * The bottle as the review list shows it. When the reader hands back a whole spreadsheet row
 * ("Tito's Handmade Vodka,1L,2.5"), the amount cells at the end and any empty cells are dropped
 * and the rest is joined with " · " ("Tito's Handmade Vodka · 1L"). Numbers before the name's end,
 * like a wine's vintage, stay. Anything that isn't a row is left as it is.
 */
export function countSheetLabel(heard: string): string {
  const text = heard.trim();
  if (!text.includes(',')) return text;
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      cells.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  cells.push(cell.trim());
  const amount = /^[\d.\/%\s$-]+$/;
  while (cells.length && (cells[cells.length - 1] === '' || amount.test(cells[cells.length - 1]))) cells.pop();
  const kept = cells.filter((c) => c !== '');
  return kept.length ? kept.join(' · ') : text;
}

/** The count's date from the sheet, as yyyy-mm-dd, if it's a real date and not in the future; else ''. */
export function cleanCountSheetDate(raw: unknown, today: Date = new Date()): string {
  return cleanPastDate(raw && typeof raw === 'object' ? (raw as { date?: unknown }).date : '', today);
}

/** A yyyy-mm-dd date the AI read, if it's a real one and not in the future; else ''. */
export function cleanPastDate(d: unknown, today: Date = new Date()): string {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const [y, m, day] = d.split('-').map(Number);
  const date = new Date(y, m - 1, day);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== day) return '';
  if (y < 2000 || date.getTime() > today.getTime()) return '';
  return d;
}
