/**
 * Import your bottle list: turns a bar's own inventory sheet, bottle list or price list
 * (Excel, CSV, PDF, or a Google Sheet or Doc) into price-list rows you review before saving.
 * Pure functions only, shared by the browser and the server, so every rule here is unit-tested.
 * The AI call lives in src/lib/server/invoice-ai.ts; the review screen is InvoiceScanner (mode "import").
 */

/** Spreadsheets become plain text in the browser; this is the most text one import sends. */
export const MAX_IMPORT_TEXT = 1_500_000;
/** Rows read per import. A bar's whole back bar is rarely over a few hundred. */
export const MAX_IMPORT_ROWS = 1000;
/** Rows the AI reads at once. Parts are read side by side, so a long list takes about as long as a short one. */
export const ROWS_PER_PART = 80;
/** Imports per account per day. Each one costs AI time. */
export const DAILY_IMPORT_LIMIT = 10;
/** Marks an import in the invoice_scans log (media_type), so invoices and imports have separate limits. */
export const IMPORT_LOG_PREFIX = 'import:';

export const NEEDS_PRO_IMPORT_MESSAGE = 'Importing a bottle list is part of Shakewise Pro.';

export type SpreadsheetKind = 'xlsx' | 'csv';

/** Which reader a chosen file needs, from its name and type. */
export function importFileKind(file: { name: string; type: string }): SpreadsheetKind | 'pdf' | 'image' | 'unsupported' | 'old-excel' {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  if (name.endsWith('.csv') || name.endsWith('.tsv') || file.type === 'text/csv' || file.type === 'text/tab-separated-values') return 'csv';
  if (name.endsWith('.xls') || file.type === 'application/vnd.ms-excel') return 'old-excel';
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
  if (file.type.startsWith('image/')) return 'image';
  return 'unsupported';
}

export const UNSUPPORTED_FILE_MESSAGE = 'Use an Excel file (.xlsx), a CSV, a PDF, or a photo. You can also paste a Google Sheets or Docs link.';
export const OLD_EXCEL_MESSAGE = 'That’s an old Excel file (.xls). Open it in Excel and use Save As → Excel Workbook (.xlsx) or CSV, then upload that.';

// ---------------------------------------------------------------- Google links

export type GoogleLink = { kind: 'sheet'; id: string; gid: string | null } | { kind: 'doc'; id: string };

/** Google file ids are letters, digits, - and _. Anything else is not a link we fetch. */
const GOOGLE_ID = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * Reads a Google Sheets or Docs share link. Only docs.google.com links are accepted, and the
 * server only ever fetches the export address built from the id here, never the pasted URL.
 */
export function parseGoogleLink(input: string): GoogleLink | { error: string } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { error: 'Paste the whole link, starting with https://docs.google.com/' };
  }
  const host = url.hostname.toLowerCase();
  if (host === 'drive.google.com') {
    return {
      error: 'That’s a Google Drive file link. Open the file in Google Sheets or Docs and copy the link from there, or download it and upload the file.',
    };
  }
  if (url.protocol !== 'https:' || host !== 'docs.google.com') {
    return { error: 'Only Google Sheets and Google Docs links work here. For other files, download them and upload the file.' };
  }
  const match = url.pathname.match(/^\/(spreadsheets|document)\/d\/([^/]+)/);
  if (!match || !GOOGLE_ID.test(match[2])) return { error: 'That doesn’t look like a Google Sheets or Docs link.' };
  if (match[1] === 'document') return { kind: 'doc', id: match[2] };
  // The tab you're looking at is in the link as #gid=123 or ?gid=123.
  const gid = url.searchParams.get('gid') ?? new URLSearchParams(url.hash.replace(/^#/, '')).get('gid');
  return { kind: 'sheet', id: match[2], gid: gid && /^\d{1,12}$/.test(gid) ? gid : null };
}

/** The export address the server fetches. A whole spreadsheet comes as .xlsx so every tab is read. */
export function googleExportUrl(link: GoogleLink): string {
  return link.kind === 'doc'
    ? `https://docs.google.com/document/d/${link.id}/export?format=txt`
    : `https://docs.google.com/spreadsheets/d/${link.id}/export?format=xlsx`;
}

export const GOOGLE_NOT_SHARED_MESSAGE =
  'Shakewise couldn’t open that link. In Google, click Share → General access → “Anyone with the link” (Viewer), then try again. Or download it and upload the file.';

// ---------------------------------------------------------------- Spreadsheets to text

type Cell = string | number | boolean | Date | null | undefined;

function cellText(v: Cell): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 10000) / 10000) : '';
  return String(v).replace(/\s+/g, ' ').trim();
}

function csvCell(s: string): string {
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const SHEET_MARK = '## Sheet: ';

/**
 * Every tab of a workbook as CSV-style text, one "## Sheet: name" heading per tab.
 * Empty rows, empty columns at the end of a row and empty tabs are dropped, so the AI reads less.
 */
export function sheetsToText(sheets: { sheet: string; data: Cell[][] }[]): string {
  const parts: string[] = [];
  for (const { sheet, data } of sheets) {
    const rows: string[] = [];
    for (const row of data) {
      const cells = row.map(cellText);
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      if (cells.length) rows.push(cells.map(csvCell).join(','));
    }
    if (rows.length) parts.push(`${SHEET_MARK}${sheet.trim() || 'Sheet'}\n${rows.join('\n')}`);
  }
  return parts.join('\n\n');
}

/** A CSV or tab-separated file as the same text: tabs become commas, blank lines go. */
export function csvToText(raw: string, name = 'Sheet'): string {
  const lines = raw
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .map((l) => (l.includes('\t') && !l.includes(',') ? l.split('\t').map((c) => csvCell(c.trim())).join(',') : l.trim()))
    .filter((l) => l.replace(/[,"\s]/g, '') !== '');
  return lines.length ? `${SHEET_MARK}${name}\n${lines.join('\n')}` : '';
}

/**
 * Splits a long list into parts of ROWS_PER_PART rows for the AI. Each part repeats its tab's
 * name and first row (usually the column headings), so every part knows which column is the price.
 * Returns the parts and how many rows were left out past MAX_IMPORT_ROWS.
 */
export function splitIntoParts(text: string, rowsPerPart = ROWS_PER_PART, maxRows = MAX_IMPORT_ROWS): { parts: string[]; skippedRows: number } {
  const parts: string[] = [];
  let sheet = 'Sheet';
  let header: string | null = null;
  let current: string[] = [];
  let rowsInPart = 0;
  let rows = 0;
  let skippedRows = 0;

  const flush = () => {
    if (rowsInPart > 0) parts.push(current.join('\n'));
    current = [];
    rowsInPart = 0;
  };
  const startPart = (continued: boolean) => {
    current = [`${SHEET_MARK}${sheet}${continued ? ' (continued)' : ''}`];
    if (header !== null) current.push(header);
  };

  // Form uploads turn every line break into \r\n, so both kinds are line breaks here.
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    if (line.startsWith(SHEET_MARK)) {
      flush();
      sheet = line.slice(SHEET_MARK.length).trim() || 'Sheet';
      header = null;
      startPart(false);
      continue;
    }
    if (current.length === 0) startPart(false);
    if (header === null) {
      // A tab's first row is its headings: kept with every part, not counted as a bottle.
      header = line;
      current.push(line);
      continue;
    }
    if (rows >= maxRows) {
      skippedRows += 1;
      continue;
    }
    if (rowsInPart >= rowsPerPart) {
      flush();
      startPart(true);
    }
    current.push(line);
    rowsInPart += 1;
    rows += 1;
  }
  flush();
  return { parts, skippedRows };
}

/** One combined read from several parts, ready for cleanInvoice(). */
export function mergeReads(reads: unknown[]): { vendor: null; invoice_date: null; lines: unknown[] } {
  const lines: unknown[] = [];
  for (const read of reads) {
    const r = read && typeof read === 'object' ? (read as { lines?: unknown }) : {};
    if (Array.isArray(r.lines)) lines.push(...r.lines);
  }
  return { vendor: null, invoice_date: null, lines };
}

/** Runs tasks with at most `limit` at once, keeping their order. */
export async function inBatches<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}
