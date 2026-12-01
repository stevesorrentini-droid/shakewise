import { errorResponse, getAdminDb, getStripe, NOT_SET_UP, siteOrigin, userFromRequest } from '@/lib/server/stripe';

/** Opens Stripe's billing page, where a Pro customer can change their card, see invoices or cancel. */
export async function POST(req: Request) {
  const stripe = getStripe();
  const db = getAdminDb();
  if (!stripe || !db) return errorResponse(503, NOT_SET_UP);

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  const { data } = await db.from('subscriptions').select('stripe_customer_id').eq('user_id', user.id).maybeSingle();
  if (!data?.stripe_customer_id) return errorResponse(404, "There's no billing account for this email yet.");

  try {
    const portal = await stripe.billingPortal.sessions.create({
      customer: data.stripe_customer_id,
      return_url: siteOrigin(req),
    });
    return Response.json({ url: portal.url });
  } catch (err) {
    console.error('Billing portal failed', err);
    return errorResponse(502, "Couldn't open billing. Try again in a minute.");
  }
}
