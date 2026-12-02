import { checkoutParams, isProStatus } from '@/lib/billing';
import { errorResponse, getAdminDb, getStripe, NOT_SET_UP, siteOrigin, userFromRequest } from '@/lib/server/stripe';

/** Starts a Stripe Checkout for Shakewise Pro and returns its URL. */
export async function POST(req: Request) {
  const stripe = getStripe();
  const db = getAdminDb();
  const priceId = process.env.STRIPE_PRICE_ID;
  if (!stripe || !db || !priceId) return errorResponse(503, NOT_SET_UP);

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, 'Sign in first, then try again.');

  const { data: existing } = await db
    .from('subscriptions')
    .select('stripe_customer_id, status')
    .eq('user_id', user.id)
    .maybeSingle();
  if (existing && isProStatus(existing.status)) return errorResponse(409, "You're already on Shakewise Pro.");

  const origin = siteOrigin(req);
  try {
    // A free trial for anyone who has never had a subscription; the card is taken up front.
    const session = await stripe.checkout.sessions.create(
      checkoutParams({
        priceId,
        userId: user.id,
        email: user.email,
        existingCustomerId: existing?.stripe_customer_id,
        hadSubscription: Boolean(existing),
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
