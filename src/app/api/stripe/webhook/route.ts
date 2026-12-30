import type Stripe from 'stripe';
import { handleStripeEvent, type SubscriptionLike } from '@/lib/billing';
import { heycatchEvent, heycatchIdentify } from '@/lib/server/heycatch';
import { errorResponse, getAdminDb, getStripe, NOT_SET_UP } from '@/lib/server/stripe';

/**
 * Stripe calls this when someone subscribes, renews, changes their card or cancels.
 * The signature check proves the message really came from Stripe.
 */
export async function POST(req: Request) {
  const stripe = getStripe();
  const db = getAdminDb();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !db || !secret) return errorResponse(503, NOT_SET_UP);

  const signature = req.headers.get('stripe-signature');
  if (!signature) return errorResponse(400, 'Missing Stripe signature.');

  const payload = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, secret);
  } catch {
    return errorResponse(400, 'Invalid Stripe signature.');
  }

  try {
    const result = await handleStripeEvent(event, {
      retrieveSubscription: async (id) => (await stripe.subscriptions.retrieve(id)) as SubscriptionLike,
      async saveSubscription(row) {
        const { error } = await db
          .from('subscriptions')
          .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'stripe_subscription_id' });
        if (error) throw new Error(error.message);
      },
      async findUserByCustomer(customerId) {
        const { data } = await db
          .from('subscriptions')
          .select('user_id')
          .eq('stripe_customer_id', customerId)
          .limit(1);
        return (data?.[0] as { user_id?: string } | undefined)?.user_id ?? null;
      },
    });
    // HeyCatch: a finished checkout is a new subscription (Stripe only sends it once it's paid or
    // the trial started). Sent after it's saved; it never fails the webhook.
    if (result === 'saved' && event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.client_reference_id) {
        await heycatchIdentify(session.client_reference_id, { plan: 'pro' });
        await heycatchEvent('subscription_started', session.client_reference_id, { plan: 'pro' });
      }
    }
    return Response.json({ received: true, result });
  } catch (err) {
    // A 500 makes Stripe retry later, so a brief database hiccup doesn't lose a payment.
    console.error('Stripe webhook failed', event.type, err);
    return errorResponse(500, 'Could not record this event.');
  }
}
