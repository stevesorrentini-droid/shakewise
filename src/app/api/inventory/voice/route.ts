import { getAnthropic, readVoiceCountWithAI } from '@/lib/server/invoice-ai';
import { hasProAccess } from '@/lib/server/pro';
import { venueFor } from '@/lib/server/venue';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/stripe';
import { cleanVoiceRead, DAILY_VOICE_LIMIT, itemsForPrompt, MAX_TRANSCRIPT, VOICE_LOG_PREFIX, type VoiceItem } from '@/lib/voice-count';

export const maxDuration = 120;

/**
 * Turns a spoken inventory count (as text from the phone's speech-to-text) into amounts per bottle on
 * the price list. Nothing is saved here: the count sheet is filled in after the bartender reviews it. Pro.
 */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, "Counting by voice isn't set up yet. Count on the sheet for now.");

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');
  const venueId = await venueFor(req, db, user.id);
  if (!(await hasProAccess(db, user.id, venueId))) return errorResponse(402, 'Inventory is part of Shakewise Pro.');

  let transcript = '';
  try {
    const body = (await req.json()) as { transcript?: unknown };
    transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
  } catch {
    transcript = '';
  }
  if (!transcript) return errorResponse(400, 'Say or type the count first.');
  if (transcript.length > MAX_TRANSCRIPT) return errorResponse(413, 'That count is too long for one go. Do the bar in sections.');

  // The bottles come from the database, not the request: only the venue's own list can be matched.
  // venueFor has already checked this person owns the venue or was invited into it, and anyone on
  // its team counts against the whole list, whoever added each bottle.
  if (!venueId) return errorResponse(400, "Couldn't tell which venue this count is for. Reload the page and pick your venue.");
  const { data: rows, error } = await db
    .from('price_items')
    .select('id, name, type, format, size_ml, units_per_case')
    .eq('venue_id', venueId);
  if (error) return errorResponse(500, "Couldn't load your price list. Try again.");
  const items: VoiceItem[] = (rows ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    type: (r.type as string) ?? '',
    format: (r.format as VoiceItem['format']) ?? 'bottle',
    sizeMl: Number(r.size_ml),
    unitsPerCase: (r.units_per_case as number | null) ?? null,
  }));
  if (items.length === 0) return errorResponse(400, 'Add bottles to your price list first, so the count has something to match.');

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .like('media_type', `${VOICE_LOG_PREFIX}%`)
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_VOICE_LIMIT) {
    return errorResponse(429, `That's ${DAILY_VOICE_LIMIT} voice counts today, the daily limit. Count on the sheet for now.`);
  }

  try {
    const raw = await readVoiceCountWithAI(ai, transcript, itemsForPrompt(items));
    const lines = cleanVoiceRead(raw, items);
    await db.from('invoice_scans').insert({
      user_id: user.id,
      media_type: `${VOICE_LOG_PREFIX}speech`,
      bytes: transcript.length,
      line_count: lines.length,
    });
    return Response.json({ lines });
  } catch (err) {
    console.error('Voice count read failed', err);
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 529 || status === 503) return errorResponse(502, 'The reader is busy. Try again in a minute.');
    return errorResponse(502, "Couldn't read that count. Try again, or count on the sheet.");
  }
}
