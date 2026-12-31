import { cleanToastHost, isGuid } from '@/lib/toast';
import { hasProAccess } from '@/lib/server/pro';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/stripe';
import { checkToastConnection, ToastError } from '@/lib/server/toast';
import { venueAccessFor } from '@/lib/server/venue';

export const maxDuration = 60;

/** Owners and Managers connect the venue they have open. */
async function managerOf(req: Request) {
  const db = getAdminDb();
  if (!db) return { error: errorResponse(503, "Connecting Toast isn't set up yet.") };
  const user = await userFromRequest(req, db);
  if (!user) return { error: errorResponse(401, 'Sign in first, then try again.') };
  const access = await venueAccessFor(req, db, user.id);
  if (!access) return { error: errorResponse(404, 'Open a venue first.') };
  if (access.role === 'staff') return { error: errorResponse(403, 'Only the owner or a Manager can connect Toast.') };
  return { db, user, venueId: access.id };
}

/**
 * Connect Toast: checks the pasted read-only credentials against Toast (sign in, read the
 * location's orders), then saves them, the secret in Supabase Vault. Replaces an earlier connection.
 */
export async function POST(req: Request) {
  const who = await managerOf(req);
  if ('error' in who) return who.error;
  const { db, user, venueId } = who;
  if (!(await hasProAccess(db, user.id, venueId))) return errorResponse(402, 'Pulling sales from Toast is part of Shakewise Pro.');

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (k: string) => (typeof body[k] === 'string' ? (body[k] as string).trim() : '');
  const apiHost = cleanToastHost(str('apiHost'));
  const clientId = str('clientId');
  const clientSecret = str('clientSecret');
  const restaurantGuid = str('restaurantGuid').toLowerCase();
  if (!apiHost) return errorResponse(400, 'Paste the API access URL from Toast Web. It looks like https://ws-api.toasttab.com.');
  if (!clientId || clientId.length > 200) return errorResponse(400, 'Paste the client ID from Toast Web.');
  if (!clientSecret || clientSecret.length > 500) return errorResponse(400, 'Paste the client secret from Toast Web.');
  if (!isGuid(restaurantGuid)) return errorResponse(400, "Paste the location's GUID from Toast Web. It looks like 4622e7a9-b4be-3fef-9220-b3dad273e0b4.");

  let name = '';
  try {
    ({ name } = await checkToastConnection({ apiHost, clientId, clientSecret, restaurantGuid }));
  } catch (err) {
    if (err instanceof ToastError) return errorResponse(err.status === 502 || err.status === 429 ? 502 : 400, err.message);
    return errorResponse(502, "Couldn't check those with Toast. Try again in a minute.");
  }

  const { error } = await db.rpc('toast_connect', {
    p_venue: venueId,
    p_host: apiHost,
    p_client_id: clientId,
    p_guid: restaurantGuid,
    p_name: name,
    p_secret: clientSecret,
    p_user: user.id,
  });
  if (error) return errorResponse(500, "Toast checked out, but the connection couldn't be saved. Try again.");
  return Response.json({ connected: true, restaurantName: name });
}

/** Disconnect Toast: removes the connection and its secret. */
export async function DELETE(req: Request) {
  const who = await managerOf(req);
  if ('error' in who) return who.error;
  const { error } = await who.db.from('toast_connections').delete().eq('venue_id', who.venueId);
  if (error) return errorResponse(500, "Couldn't disconnect Toast. Try again.");
  return Response.json({ connected: false });
}
