import { codeProUntil, normalizeCode } from '@/lib/pro-codes';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/stripe';

const NOT_VALID = "That code isn't valid. Check it and try again.";

/**
 * Uses a Pro code for the signed-in account: Pro for the code's days, no card. Each code works
 * once, for one account; using your own code again just says how long it runs.
 */
export async function POST(req: Request) {
  const db = getAdminDb();
  if (!db) return errorResponse(503, "Codes aren't set up yet.");
  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then add your code.');

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const code = normalizeCode((body as { code?: unknown } | null)?.code);
  if (!code) return errorResponse(400, NOT_VALID);

  const { data: row, error } = await db.from('pro_codes').select('code, days, redeemed_by, pro_until').eq('code', code).maybeSingle();
  if (error) {
    console.error('Pro code lookup failed', error);
    return errorResponse(503, "Codes aren't set up yet.");
  }
  if (!row) return errorResponse(404, NOT_VALID);
  if (row.redeemed_by === user.id) return Response.json({ code, proUntil: row.pro_until });
  if (row.redeemed_by) return errorResponse(409, 'That code has already been used.');

  const { data: mine } = await db.from('pro_codes').select('code').eq('redeemed_by', user.id).limit(1);
  if ((mine ?? []).length > 0) return errorResponse(409, 'This account already has a code.');

  const proUntil = codeProUntil(Date.now(), row.days).toISOString();
  // Only if nobody used it in the meantime.
  const { data: taken, error: takeError } = await db
    .from('pro_codes')
    .update({ redeemed_by: user.id, redeemed_at: new Date().toISOString(), pro_until: proUntil })
    .eq('code', code)
    .is('redeemed_by', null)
    .select('code');
  if (takeError) {
    console.error('Pro code update failed', takeError);
    return errorResponse(503, "Couldn't add the code just now. Try again in a minute.");
  }
  if (!taken?.length) return errorResponse(409, 'That code has already been used.');
  return Response.json({ code, proUntil });
}
