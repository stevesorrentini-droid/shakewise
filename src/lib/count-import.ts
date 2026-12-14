import { VOICE_LOG_PREFIX } from './voice-count';

/**
 * Uploading a count the bar already has (src/app/api/inventory/import): the bottles and amounts
 * are read and matched like a voice count, then open on the count sheet to check and save.
 */

/** Logged like a voice count, so both share one daily limit. */
export const COUNT_IMPORT_LOG = `${VOICE_LOG_PREFIX}sheet-`;

/** Spreadsheet text sent for one count (about 2,000 rows). */
export const MAX_COUNT_SHEET_TEXT = 200_000;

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
