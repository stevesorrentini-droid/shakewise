import { checkoutParams, isProStatus } from '@/lib/billing';
import { errorResponse, getAdminDb, getStripe, NOT_SET_UP, siteOrigin, userFromRequest } from '@/lib/server/stripe';
import { venueFor } from '@/lib/server/venue';

/** Starts a Stripe Checkout for Shakewise Pro, for the open venue, and returns its URL. */
export async function POST(req: Request) {
  const stripe = getStripe();
  const db = getAdminDb();
  const priceId = process.env.STRIPE_PRICE_ID;
  if (!stripe || !db || !priceId) return errorResponse(503, NOT_SET_UP);

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  const venueId = await venueFor(req, db, user.id);
  if (!venueId) return errorResponse(400, 'Pick a venue first, then try again.');

  // Every subscription this person has had: Pro is per venue, the free trial is once per person,
  // and one Stripe customer pays for all their venues.
  const { data } = await db.from('subscriptions').select('stripe_customer_id, status, venue_id').eq('user_id', user.id);
  const subs = (data ?? []) as { stripe_customer_id: string; status: string; venue_id: string | null }[];
  if (subs.some((s) => s.venue_id === venueId && isProStatus(s.status))) return errorResponse(409, 'This venue is already on Shakewise Pro.');

  const origin = siteOrigin(req);
  try {
    // A free trial for anyone who has never had a subscription; the card is taken up front.
    const session = await stripe.checkout.sessions.create(
      checkoutParams({
        priceId,
        userId: user.id,
        venueId,
        email: user.email,
        existingCustomerId: subs[0]?.stripe_customer_id,
        hadSubscription: subs.length > 0,
        origin,
      }),
    );
    if (!session.url) throw new Error('Stripe returned no checkout URL');
    return Response.json({ url: session.url });
  } catch (err) {
    console.error('Checkout failed', err);
    return errorResponse(502, "Couldn't open the payment page. Try again in a minute.");
  }
}
