import { hasProAccess } from '@/lib/server/pro';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/stripe';
import { pullToastSales, ToastError, venueToastCredentials } from '@/lib/server/toast';
import { venueAccessFor } from '@/lib/server/venue';

// Two months of business days, a day at a time under Toast's rate limit.
export const maxDuration = 300;

/**
 * Pull from Toast: items sold over business days `from`..`to` at the connected location, as a
 * product mix report. Nothing is saved here; the browser sends the report through the same reader
 * and review as an uploaded one. Pro.
 */
export async function POST(req: Request) {
  const db = getAdminDb();
  if (!db) return errorResponse(503, "Pulling from Toast isn't set up yet.");
  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');
  const access = await venueAccessFor(req, db, user.id);
  if (!access) return errorResponse(404, 'Open a venue first.');
  if (!(await hasProAccess(db, user.id, access.id))) return errorResponse(402, 'Pulling sales from Toast is part of Shakewise Pro.');

  const body = (await req.json().catch(() => ({}))) as { from?: unknown; to?: unknown };
  const from = typeof body.from === 'string' ? body.from : '';
  const to = typeof body.to === 'string' ? body.to : '';

  const creds = await venueToastCredentials(db, access.id).catch(() => null);
  if (!creds) return errorResponse(404, 'Toast isn’t connected for this venue. The owner or a Manager connects it on The Pass, under Edit · Team.');

  try {
    const result = await pullToastSales(creds, from, to);
    await db.from('toast_connections').update({ last_pull_at: new Date().toISOString(), last_error: '' }).eq('venue_id', access.id);
    return Response.json({ ...result, from, to });
  } catch (err) {
    const message = err instanceof ToastError ? err.message : "Couldn't pull sales from Toast. Try again in a minute.";
    await db.from('toast_connections').update({ last_error: message.slice(0, 500) }).eq('venue_id', access.id);
    return errorResponse(err instanceof ToastError ? err.status : 502, message);
  }
}
