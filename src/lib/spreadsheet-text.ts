/**
 * A spreadsheet becomes text in the browser: the file never leaves as-is, and Excel needs no
 * server reader. Used by bottle-list import and the POS sales upload. Browser only.
 */
import { csvToText, MAX_IMPORT_TEXT, sheetsToText, type SpreadsheetKind } from './bottle-import';

export async function spreadsheetText(
  file: File,
  kind: SpreadsheetKind,
  emptyMessage = 'That file looks empty. Check it has your bottles in it.',
): Promise<string | { error: string }> {
  try {
    const text =
      kind === 'csv'
        ? csvToText(await file.text(), file.name.replace(/\.[^.]+$/, '') || 'Sheet')
        : sheetsToText(await (await import('read-excel-file/browser')).default(file));
    if (!text) return { error: emptyMessage };
    if (text.length > MAX_IMPORT_TEXT) return { error: 'That spreadsheet is too big. Delete tabs or columns you don’t need and try again.' };
    return text;
  } catch {
    return {
      error:
        kind === 'csv'
          ? 'That CSV couldn’t be opened. Try exporting it again.'
          : 'That Excel file couldn’t be opened. Try saving it again, or export it as CSV.',
    };
  }
}
