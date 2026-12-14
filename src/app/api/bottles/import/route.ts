import readXlsxFile from 'read-excel-file/node';
import {
  DAILY_IMPORT_LIMIT,
  GOOGLE_NOT_SHARED_MESSAGE,
  IMPORT_LOG_PREFIX,
  inBatches,
  MAX_IMPORT_TEXT,
  mergeReads,
  NEEDS_PRO_IMPORT_MESSAGE,
  parseGoogleLink,
  sheetsToText,
  splitIntoParts,
  googleExportUrl,
  type GoogleLink,
} from '@/lib/bottle-import';
import { cleanInvoice, INVOICE_TYPES, MAX_INVOICE_BYTES, type InvoiceMediaType } from '@/lib/invoice';
import { getAnthropic, readBottleListWithAI } from '@/lib/server/invoice-ai';
import { hasProAccess } from '@/lib/server/pro';
import { venueFor } from '@/lib/server/venue';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/stripe';
import { takeUpload } from '@/lib/server/uploads';

// A long spreadsheet is read in parts side by side; a long PDF in one go. Hobby allows up to 300 s.
export const maxDuration = 300;

/** Parts read at the same time. */
const PARALLEL_PARTS = 6;
/** Biggest Google export fetched (a whole workbook as .xlsx). */
const MAX_GOOGLE_BYTES = 10 * 1024 * 1024;

type Source = { kind: 'file'; base64: string; mediaType: InvoiceMediaType; bytes: number; label: string } | { kind: 'text'; text: string; label: string };

/**
 * Reads a bar's own bottle list (PDF, photo, spreadsheet text from the browser, or a Google
 * Sheets/Docs link) and returns its bottles for review. Nothing is saved here. Pro feature.
 */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, "Importing isn't set up yet. Add bottles with + Add a bottle for now.");

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');
  const venueId = await venueFor(req, db, user.id);
  if (!(await hasProAccess(db, user.id, venueId))) return errorResponse(402, NEEDS_PRO_IMPORT_MESSAGE);

  let form: FormData | null = null;
  try {
    form = await req.formData();
  } catch {
    form = null;
  }
  const file = form?.get('file');
  const text = form?.get('text');
  const url = form?.get('url');
  const upload = form?.get('upload');
  const name = String(form?.get('name') ?? '').slice(0, 120);

  let source: Source;
  if (file instanceof File) {
    if (!(INVOICE_TYPES as readonly string[]).includes(file.type)) {
      return errorResponse(415, 'Use an Excel file (.xlsx), a CSV, a PDF, or a photo.');
    }
    if (file.size > MAX_INVOICE_BYTES) return errorResponse(413, 'That file is over 4 MB. Try the Excel or CSV version instead.');
    source = {
      kind: 'file',
      base64: Buffer.from(await file.arrayBuffer()).toString('base64'),
      mediaType: file.type as InvoiceMediaType,
      bytes: file.size,
      label: file.type === 'application/pdf' ? 'pdf' : 'photo',
    };
  } else if (typeof upload === 'string' && upload) {
    // A PDF or photo over 4 MB, put in Storage by the browser first (lib/uploads.ts).
    const taken = await takeUpload(req, user.id, upload);
    if ('error' in taken) return errorResponse(taken.status, taken.error);
    source = { kind: 'file', ...taken, label: taken.mediaType === 'application/pdf' ? 'pdf' : 'photo' };
  } else if (typeof text === 'string' && text.trim()) {
    if (text.length > MAX_IMPORT_TEXT) return errorResponse(413, 'That spreadsheet is too big. Delete tabs or columns you don’t need and try again.');
    source = { kind: 'text', text, label: name.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx' };
  } else if (typeof url === 'string' && url.trim()) {
    const link = parseGoogleLink(url);
    if ('error' in link) return errorResponse(400, link.error);
    const fetched = await fetchGoogle(link);
    if ('error' in fetched) return errorResponse(fetched.status, fetched.error);
    source = { kind: 'text', text: fetched.text, label: link.kind === 'doc' ? 'google_doc' : 'google_sheet' };
  } else {
    return errorResponse(400, 'Choose a file, or paste a Google Sheets or Docs link.');
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .like('media_type', `${IMPORT_LOG_PREFIX}%`)
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_IMPORT_LIMIT) {
    return errorResponse(429, `That's ${DAILY_IMPORT_LIMIT} imports today, the daily limit. Try again tomorrow.`);
  }

  try {
    let raw: unknown;
    let skippedRows = 0;
    let unreadParts = 0;
    if (source.kind === 'file') {
      raw = await readBottleListWithAI(ai, source, 20000);
    } else {
      const split = splitIntoParts(source.text);
      if (split.parts.length === 0) return errorResponse(422, 'That file looks empty. Check it has your bottles in it.');
      skippedRows = split.skippedRows;
      const results = await inBatches(
        split.parts.map((part) => () => readBottleListWithAI(ai, { kind: 'text', text: part }).catch((err: unknown) => ({ failed: err }))),
        PARALLEL_PARTS,
      );
      const read = results.filter((r) => !(r && typeof r === 'object' && 'failed' in r));
      unreadParts = results.length - read.length;
      if (read.length === 0) throw (results[0] as { failed: unknown }).failed;
      raw = mergeReads(read);
    }
    const list = cleanInvoice(raw);
    await db.from('invoice_scans').insert({
      user_id: user.id,
      media_type: `${IMPORT_LOG_PREFIX}${source.label}`,
      bytes: source.kind === 'file' ? source.bytes : source.text.length,
      line_count: list.lines.length,
    });
    return Response.json({ ...list, vendor: '', invoiceDate: '', skippedRows, unreadParts });
  } catch (err) {
    console.error('Bottle list import failed', err);
    return errorResponse(502, importFailureMessage(err));
  }
}

/** Fetches the export of a shared Google Sheet (every tab, as .xlsx) or Doc (as text). */
async function fetchGoogle(link: GoogleLink): Promise<{ text: string } | { status: number; error: string }> {
  let res: Response;
  try {
    res = await fetch(googleExportUrl(link), { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
  } catch {
    return { status: 502, error: 'Google didn’t answer. Try again, or download the file and upload it.' };
  }
  const finalHost = (() => {
    try {
      return new URL(res.url).hostname;
    } catch {
      return '';
    }
  })();
  const type = res.headers.get('content-type') ?? '';
  // Not shared: Google sends you to its sign-in page (HTML) instead of the file.
  if (!res.ok || finalHost === 'accounts.google.com' || type.includes('text/html')) {
    return { status: 403, error: GOOGLE_NOT_SHARED_MESSAGE };
  }
  if (Number(res.headers.get('content-length') ?? 0) > MAX_GOOGLE_BYTES) {
    return { status: 413, error: 'That Google file is too big. Delete tabs you don’t need, or download just the bottle list.' };
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_GOOGLE_BYTES) {
    return { status: 413, error: 'That Google file is too big. Delete tabs you don’t need, or download just the bottle list.' };
  }
  if (link.kind === 'doc') return { text: bytes.toString('utf8').replace(/^﻿/, '').slice(0, MAX_IMPORT_TEXT) };
  try {
    const sheets = await readXlsxFile(bytes);
    // A link to one tab (…#gid=123) still reads every tab: bottle lists are often split by category.
    return { text: sheetsToText(sheets).slice(0, MAX_IMPORT_TEXT) };
  } catch {
    return { status: 422, error: 'That Google Sheet couldn’t be opened. Download it as Excel and upload the file instead.' };
  }
}

/** Says what actually went wrong, so a setup problem never blames the file. */
function importFailureMessage(err: unknown): string {
  const status = (err as { status?: number })?.status;
  if (status === 429 || status === 529 || status === 503) return 'The reader is busy. Try again in a minute.';
  if (status && status >= 400 && status < 500 && status !== 413) {
    return "Importing isn't working right now (a problem on Shakewise's side, not your file). Use + Add a bottle for now.";
  }
  if (err instanceof Error && err.message.startsWith('The invoice was too long')) {
    return 'That PDF is too long to read at once. Upload the Excel or CSV version instead: long spreadsheets are read in parts.';
  }
  return "Couldn't read that file. Try the Excel or CSV version, or a clearer PDF.";
}
