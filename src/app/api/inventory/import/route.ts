import { INVOICE_TYPES, MAX_INVOICE_BYTES, type InvoiceMediaType } from '@/lib/invoice';
import { getAnthropic, readCountSheetWithAI, type BottleListInput } from '@/lib/server/invoice-ai';
import { hasProAccess } from '@/lib/server/pro';
import { venueFor } from '@/lib/server/venue';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/stripe';
import { takeUpload } from '@/lib/server/uploads';
import { cleanCountSheetDate, COUNT_IMPORT_LOG, MAX_COUNT_SHEET_TEXT } from '@/lib/count-import';
import { cleanVoiceRead, DAILY_VOICE_LIMIT, itemsForPrompt, VOICE_LOG_PREFIX, type VoiceItem } from '@/lib/voice-count';

export const maxDuration = 120;

/**
 * Reads an inventory count the bar already has (a spreadsheet, PDF or photo of a count sheet) and
 * matches each bottle to the price list. Nothing is saved here: the amounts open on the count sheet
 * for review, and the count is saved from there. Pro.
 */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, "Uploading a count isn't set up yet. Count on the sheet for now.");

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');
  const venueId = await venueFor(req, db, user.id);
  if (!(await hasProAccess(db, user.id, venueId))) return errorResponse(402, 'Inventory is part of Shakewise Pro.');
  if (!venueId) return errorResponse(400, "Couldn't tell which venue this count is for. Reload the page and pick your venue.");

  let form: FormData | null = null;
  try {
    form = await req.formData();
  } catch {
    form = null;
  }
  const file = form?.get('file');
  const text = form?.get('text');
  const upload = form?.get('upload');

  let input: BottleListInput;
  let kind: string;
  if (file instanceof File) {
    if (!(INVOICE_TYPES as readonly string[]).includes(file.type)) return errorResponse(415, 'Use an Excel file (.xlsx), a CSV, a PDF, or a photo.');
    if (file.size > MAX_INVOICE_BYTES) return errorResponse(413, 'That file is over 4 MB. Try again.');
    input = { kind: 'file', base64: Buffer.from(await file.arrayBuffer()).toString('base64'), mediaType: file.type as InvoiceMediaType };
    kind = file.type === 'application/pdf' ? 'pdf' : 'photo';
  } else if (typeof upload === 'string' && upload) {
    const taken = await takeUpload(req, user.id, upload);
    if ('error' in taken) return errorResponse(taken.status, taken.error);
    input = { kind: 'file', base64: taken.base64, mediaType: taken.mediaType };
    kind = taken.mediaType === 'application/pdf' ? 'pdf' : 'photo';
  } else if (typeof text === 'string' && text.trim()) {
    if (text.length > MAX_COUNT_SHEET_TEXT) return errorResponse(413, 'That spreadsheet is too big. Delete tabs or columns you don’t need and try again.');
    input = { kind: 'text', text };
    kind = 'sheet';
  } else {
    return errorResponse(400, 'Choose your count: an Excel or CSV file, a PDF or a photo.');
  }

  const { data: rows, error } = await db.from('price_items').select('id, name, type, format, size_ml, units_per_case').eq('venue_id', venueId);
  if (error) return errorResponse(500, "Couldn't load your price list. Try again.");
  const items: VoiceItem[] = (rows ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    type: (r.type as string) ?? '',
    format: (r.format as VoiceItem['format']) ?? 'bottle',
    sizeMl: Number(r.size_ml),
    unitsPerCase: (r.units_per_case as number | null) ?? null,
  }));
  if (items.length === 0) return errorResponse(400, 'Add your bottles first (Import bottle list), so the count has something to match.');

  // Shares the voice count's daily limit: both are an AI read of a count.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .like('media_type', `${VOICE_LOG_PREFIX}%`)
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_VOICE_LIMIT) return errorResponse(429, `That's ${DAILY_VOICE_LIMIT} counts read today, the daily limit. Try again tomorrow.`);

  try {
    const raw = await readCountSheetWithAI(ai, input, itemsForPrompt(items));
    const lines = cleanVoiceRead(raw, items);
    if (lines.length === 0) return errorResponse(422, "No bottles with amounts found in that file. Check it's a count (bottles and how many), or try the Excel version.");
    await db.from('invoice_scans').insert({ user_id: user.id, media_type: `${COUNT_IMPORT_LOG}${kind}`, bytes: input.kind === 'text' ? input.text.length : input.base64.length, line_count: lines.length });
    return Response.json({ lines, date: cleanCountSheetDate(raw) });
  } catch (err) {
    console.error('Count import failed', err);
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 529 || status === 503) return errorResponse(502, 'The reader is busy. Try again in a minute.');
    return errorResponse(502, "Couldn't read that count. Try again, or the Excel version.");
  }
}
