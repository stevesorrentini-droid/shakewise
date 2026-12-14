import { inBatches, MAX_IMPORT_TEXT, mergeReads, splitIntoParts } from '@/lib/bottle-import';
import { INVOICE_TYPES, MAX_INVOICE_BYTES, type InvoiceMediaType } from '@/lib/invoice';
import { cleanDrinks, cleanSalesRead, DAILY_SALES_LIMIT, drinksForPrompt, SALES_LOG_PREFIX } from '@/lib/sales-report';
import { getAnthropic, readSalesWithAI } from '@/lib/server/invoice-ai';
import { hasProAccess } from '@/lib/server/pro';
import { venueFor } from '@/lib/server/venue';
import { cleanPastDate } from '@/lib/count-import';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/stripe';

// Long reports are read in parts side by side; a PDF in one go. Hobby allows up to 300 s.
export const maxDuration = 300;

const PARALLEL_PARTS = 6;

/**
 * Reads a POS sales report (product mix) and matches its items to the bar's drinks, for Inventory
 * variance. Nothing is saved here: the count's "Drinks sold" is filled in after you review. Pro.
 */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, "Reading sales reports isn't set up yet. Type the drinks sold in for now.");

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');
  const venueId = await venueFor(req, db, user.id);
  if (!(await hasProAccess(db, user.id, venueId))) return errorResponse(402, 'Inventory is part of Shakewise Pro.');

  let form: FormData | null = null;
  try {
    form = await req.formData();
  } catch {
    form = null;
  }
  let drinks;
  try {
    drinks = cleanDrinks(JSON.parse(String(form?.get('drinks') ?? '[]')));
  } catch {
    drinks = cleanDrinks([]);
  }
  if (drinks.length === 0) return errorResponse(400, 'Add cocktails or bottles first, so the report has drinks to match.');

  const file = form?.get('file');
  const text = form?.get('text');
  let input: { kind: 'file'; base64: string; mediaType: InvoiceMediaType; bytes: number } | { kind: 'text'; text: string };
  if (file instanceof File) {
    if (!(INVOICE_TYPES as readonly string[]).includes(file.type)) return errorResponse(415, 'Use an Excel file (.xlsx), a CSV, a PDF, or a photo.');
    if (file.size > MAX_INVOICE_BYTES) return errorResponse(413, 'That file is over 4 MB. Export the report as Excel or CSV instead.');
    input = { kind: 'file', base64: Buffer.from(await file.arrayBuffer()).toString('base64'), mediaType: file.type as InvoiceMediaType, bytes: file.size };
  } else if (typeof text === 'string' && text.trim()) {
    if (text.length > MAX_IMPORT_TEXT) return errorResponse(413, 'That report is too big. Export just the drinks, or a shorter date range.');
    input = { kind: 'text', text };
  } else {
    return errorResponse(400, 'Choose your sales report: Excel, CSV, PDF or a photo.');
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .like('media_type', `${SALES_LOG_PREFIX}%`)
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_SALES_LIMIT) return errorResponse(429, `That's ${DAILY_SALES_LIMIT} sales reports today, the daily limit. Try again tomorrow.`);

  const list = drinksForPrompt(drinks);
  try {
    let raw: unknown;
    let partsRead: unknown[] = [];
    if (input.kind === 'file') {
      raw = await readSalesWithAI(ai, input, list, 16000);
    } else {
      const { parts } = splitIntoParts(input.text);
      if (parts.length === 0) return errorResponse(422, 'That report looks empty.');
      const results = await inBatches(
        parts.map((part) => () => readSalesWithAI(ai, { kind: 'text', text: part }, list).catch((err: unknown) => ({ failed: err }))),
        PARALLEL_PARTS,
      );
      const read = results.filter((r) => !(r && typeof r === 'object' && 'failed' in r));
      if (read.length === 0) throw (results[0] as { failed: unknown }).failed;
      partsRead = read;
      raw = mergeReads(read);
    }
    const lines = cleanSalesRead(raw, drinks);
    const { from, to } = reportDates(input.kind === 'file' ? [raw] : partsRead);
    await db.from('invoice_scans').insert({
      user_id: user.id,
      media_type: `${SALES_LOG_PREFIX}${input.kind === 'file' ? input.mediaType : 'sheet'}`.slice(0, 60),
      bytes: input.kind === 'file' ? input.bytes : input.text.length,
      line_count: lines.length,
    });
    // The dates it covers, so the report can go on the count that closes that period.
    return Response.json({ lines, from, to });
  } catch (err) {
    console.error('Sales report read failed', err);
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 529 || status === 503) return errorResponse(502, 'The reader is busy. Try again in a minute.');
    if (err instanceof Error && err.message.startsWith('The invoice was too long')) {
      return errorResponse(502, 'That PDF is too long to read at once. Export the report as Excel or CSV instead.');
    }
    return errorResponse(502, "Couldn't read that report. Try the Excel or CSV export, or type the drinks sold in.");
  }
}

/** The report's dates: from the first read (or part) that has them, kept only if real and in order. */
function reportDates(reads: unknown[]): { from: string; to: string } {
  for (const r of reads) {
    const x = r && typeof r === 'object' ? (r as { from?: unknown; to?: unknown }) : {};
    const from = cleanPastDate(x.from);
    const to = cleanPastDate(x.to) || from;
    if (from && to >= from) return { from, to };
    if (to && !from) return { from: to, to };
  }
  return { from: '', to: '' };
}
