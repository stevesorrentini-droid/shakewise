import { checkoutParams, coversShakewise, isProStatus } from '@/lib/billing';
import { errorResponse, getAdminDb, getStripe, isMissingCustomer, NOT_SET_UP, siteOrigin, userFromRequest } from '@/lib/server/stripe';
import { venueAccessFor } from '@/lib/server/venue';

/**
 * Starts a Stripe Checkout for the open venue and returns its URL: Shakewise Pro, or with
 * { product: 'bundle' } Shakewise and Searwise Pro together.
 */
export async function POST(req: Request) {
  const stripe = getStripe();
  const db = getAdminDb();
  const asked = ((await req.json().catch(() => null)) as { product?: unknown } | null)?.product;
  const product = asked === 'bundle' ? 'bundle' : 'shakewise';
  const priceId = product === 'bundle' ? process.env.STRIPE_BUNDLE_PRICE_ID : process.env.STRIPE_PRICE_ID;
  if (!stripe || !db || !priceId) return errorResponse(503, NOT_SET_UP);

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  const access = await venueAccessFor(req, db, user.id);
  if (!access) return errorResponse(400, 'Pick a venue first, then try again.');
  // The owner pays for a venue; the people they invited use its plan.
  if (access.role !== 'owner') return errorResponse(403, "Only this venue's owner can upgrade it. Ask them to.");
  const venueId = access.id;

  // Every subscription this person has had: Pro is per venue, the free trial is once per person,
  // and one Stripe customer pays for all their venues.
  const { data, error } = await db.from('subscriptions').select('*').eq('user_id', user.id);
  if (error) return errorResponse(502, "Couldn't check your plan. Try again in a minute.");
  const subs = (data ?? []) as { stripe_customer_id: string; status: string; venue_id: string | null; product?: string | null }[];
  const live = subs.filter((s) => s.venue_id === venueId && isProStatus(s.status));
  if (live.some(coversShakewise)) return errorResponse(409, 'This venue is already on Shakewise Pro.');
  // On Searwise Pro: switch that plan to both apps instead of paying for two.
  if (live.length > 0) return errorResponse(409, 'This venue has Searwise Pro. Add Shakewise to it in Searwise (Add Shakewise next to your plan), so you pay once.');

  const origin = siteOrigin(req);
  try {
    // A free trial for anyone who has never had a subscription; the card is taken up front.
    const params = (existingCustomerId: string | null | undefined) =>
      checkoutParams({
        priceId,
        userId: user.id,
        venueId,
        email: user.email,
        existingCustomerId,
        hadSubscription: subs.length > 0,
        origin,
        product,
      });
    const saved = subs.find((s) => s.stripe_customer_id)?.stripe_customer_id;
    let session;
    try {
      session = await stripe.checkout.sessions.create(params(saved));
    } catch (err) {
      // The saved customer is from another Stripe mode or was deleted: start with a fresh one.
      if (!saved || !isMissingCustomer(err)) throw err;
      console.warn('Saved Stripe customer not found; starting checkout with a new one');
      session = await stripe.checkout.sessions.create(params(null));
    }
    if (!session.url) throw new Error('Stripe returned no checkout URL');
    return Response.json({ url: session.url });
  } catch (err) {
    console.error('Checkout failed', err);
    return errorResponse(502, "Couldn't open the payment page. Try again in a minute.");
  }
}
