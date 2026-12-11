import { listAccountCocktails } from '@/lib/cocktails';
import { closestCount } from '@/lib/combined-report';
import { inventoryReport, inventoryTotals } from '@/lib/export-report';
import { listCounts } from '@/lib/inventory-db';
import { listPriceItems } from '@/lib/price-list';
import { hasProAccess } from '@/lib/server/pro';
import { corsHeaders } from '@/lib/server/sister-cors';
import { getAdminDb, userDb, userFromRequest } from '@/lib/server/stripe';
import { venueFor } from '@/lib/server/venue';

function reply(req: Request, status: number, body: unknown): Response {
  return Response.json(body, { status, headers: corsHeaders(req) });
}

export function OPTIONS(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

/**
 * The bar's count report for one venue, for Searwise's "Bar + kitchen" download: the count closest
 * to ?near= (the kitchen's count date), with its headline numbers. Read only, signed in, someone
 * on the venue, and Shakewise Pro (free during the beta).
 */
export async function GET(req: Request) {
  const db = getAdminDb();
  if (!db) return reply(req, 503, { error: "The bar report isn't available right now." });
  const user = await userFromRequest(req, db);
  if (!user) return reply(req, 401, { error: 'Sign in first, then try again.' });
  const venueId = await venueFor(req, db, user.id);
  if (!venueId) return reply(req, 404, { error: 'No bar counts for this venue in Shakewise.' });
  if (!(await hasProAccess(db, user.id, venueId))) return reply(req, 402, { error: 'Inventory is part of Shakewise Pro.' });

  // Read as the person (their row rules), not with the secret key.
  const asUser = userDb(req);
  if (!asUser) return reply(req, 401, { error: 'Sign in first, then try again.' });
  try {
    const [counts, items, cocktails, venue] = await Promise.all([
      listCounts(asUser, venueId),
      listPriceItems(asUser, venueId),
      listAccountCocktails(asUser, venueId),
      asUser.from('venues').select('name').eq('id', venueId).limit(1),
    ]);
    const near = new URL(req.url).searchParams.get('near');
    const count = near && !Number.isNaN(Date.parse(near)) ? closestCount(counts, near) : (counts[0] ?? null);
    if (!count) return reply(req, 404, { error: 'No bar counts for this venue in Shakewise.' });
    const at = Date.parse(count.countedAt);
    const previous = counts.filter((c) => c.id !== count.id && Date.parse(c.countedAt) < at).sort((a, b) => Date.parse(b.countedAt) - Date.parse(a.countedAt))[0] ?? null;
    const name = String((venue.data?.[0] as { name?: string } | undefined)?.name ?? '');
    return reply(req, 200, { report: inventoryReport(count, previous, items, cocktails, name), totals: inventoryTotals(count, previous, items, cocktails) });
  } catch (err) {
    console.error('Bar report failed', err);
    return reply(req, 502, { error: "Couldn't load the bar count. Try again in a minute." });
  }
}
