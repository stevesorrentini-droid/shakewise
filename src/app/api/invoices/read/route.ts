import { IMPORT_LOG_PREFIX } from '@/lib/bottle-import';
import { SALES_LOG_PREFIX } from '@/lib/sales-report';
import { VOICE_LOG_PREFIX } from '@/lib/voice-count';
import { cleanInvoice, INVOICE_TYPES, MAX_INVOICE_BYTES, type InvoiceMediaType } from '@/lib/invoice';
import { getAnthropic, readInvoiceWithAI } from '@/lib/server/invoice-ai';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/stripe';
import { takeUpload } from '@/lib/server/uploads';

// Reading a 2-page invoice usually takes 10 to 30 seconds.
export const maxDuration = 60;

/** Scans per account per day. Each scan costs a few cents of AI time. */
const DAILY_SCAN_LIMIT = 30;

/** Reads a distributor invoice photo or PDF and returns its lines for review. Nothing is saved here. */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, "Invoice scanning isn't set up yet. Add bottles with + Add a bottle for now.");

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  // A file of up to 4 MB comes with the request; a bigger one was put in Storage first (lib/uploads.ts).
  let file: File | null = null;
  let upload: FormDataEntryValue | null = null;
  try {
    const form = await req.formData();
    const value = form.get('file');
    file = value instanceof File ? value : null;
    upload = form.get('upload');
  } catch {
    file = null;
  }
  if (!file && typeof upload !== 'string') return errorResponse(400, 'Choose a photo or PDF of the invoice.');
  if (file && !(INVOICE_TYPES as readonly string[]).includes(file.type)) {
    return errorResponse(415, 'Use a photo (JPG or PNG) or a PDF.');
  }
  if (file && file.size > MAX_INVOICE_BYTES) return errorResponse(413, 'That file is over 4 MB. Try a smaller PDF or a photo.');

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .not('media_type', 'like', `${IMPORT_LOG_PREFIX}%`)
    .not('media_type', 'like', `${SALES_LOG_PREFIX}%`)
    .not('media_type', 'like', `${VOICE_LOG_PREFIX}%`)
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_SCAN_LIMIT) {
    return errorResponse(429, `That's ${DAILY_SCAN_LIMIT} invoices today, the daily limit. Try again tomorrow.`);
  }

  const source = file
    ? { base64: Buffer.from(await file.arrayBuffer()).toString('base64'), mediaType: file.type as InvoiceMediaType, bytes: file.size }
    : await takeUpload(req, user.id, upload);
  if ('error' in source) return errorResponse(source.status, source.error);

  try {
    const raw = await readInvoiceWithAI(ai, { base64: source.base64, mediaType: source.mediaType });
    const invoice = cleanInvoice(raw);
    await db
      .from('invoice_scans')
      .insert({ user_id: user.id, media_type: source.mediaType, bytes: source.bytes, line_count: invoice.lines.length });
    return Response.json(invoice);
  } catch (err) {
    console.error('Invoice read failed', err);
    return errorResponse(502, readFailureMessage(err));
  }
}

/** Says what actually went wrong, so a setup problem never blames the photo. */
function readFailureMessage(err: unknown): string {
  const status = (err as { status?: number })?.status;
  if (status === 429 || status === 529 || status === 503) return 'The invoice reader is busy. Try again in a minute.';
  if (status && status >= 400 && status < 500 && status !== 413) {
    return "Invoice scanning isn't working right now (a problem on Shakewise's side, not your photo). Use + Add a bottle for now.";
  }
  if (err instanceof Error && err.message.startsWith('The invoice was too long')) {
    return 'That invoice is too long to read at once. Try one page at a time.';
  }
  return "Couldn't read that invoice. Try a clearer, flatter photo, or the PDF.";
}
