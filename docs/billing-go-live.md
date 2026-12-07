# Billing: test the free trial, then go live

Shakewise Pro is $29/month per venue with a **30-day free trial**. The card is taken at the start, nothing is charged until the trial ends, and cancelling before then (Manage billing) costs nothing. One trial per account: an account that has had any subscription before gets a plain "Upgrade to Pro".

Never paste a secret key (`sk_`, `whsec_`, `rk_`) into chat, a ticket or a commit. Type them straight into Vercel.

## Part 1: test it in Stripe test mode (now)

Nothing here charges real money. The site must still be on Stripe **test** keys (`sk_test_…`).

1. Open https://www.shakewise.app/?billing=preview and sign in. Only your browser sees billing; `?billing=off` hides it again.
2. The header button should read **Start 30-day free trial · then $29/month per venue**, with the "Card needed to start…" line under it. Inventory, exports, spec sheets, import and price alerts show **Start 30-day free trial** too.
3. Click it. Stripe Checkout should say **30 days free**, then $29.00/month. Pay with card `4242 4242 4242 4242`, any future date, any CVC, any ZIP.
4. Back on Shakewise: "Your free trial has started…", and the badge reads **Pro · free trial until (date 30 days out)**. Pro features unlock.
5. In the Stripe dashboard (test mode) → Customers: the subscription shows **Trialing** and $0.00 paid.
6. **Manage billing** → cancel the plan. Back on Shakewise the badge reads **Pro · ends (trial end date)**.
7. **No second trial:** in Stripe, cancel the subscription immediately. Refresh Shakewise: the button now reads **Upgrade to Pro · $29/month per venue** (no trial), and Checkout asks for $29 today.
8. **The trial ending (optional, good QA practice):** Stripe → Billing → **Test clocks**. Create a customer on a test clock, start a trial for them, then advance the clock 31 days. The subscription should go Trialing → Active with a $29 invoice paid, and the webhook should update the badge to plain **Pro**. Try the declining card `4000 0000 0000 0341` to see a failed first charge (Past due, still Pro while Stripe retries).
9. Vercel → Logs: no errors from `/api/billing/checkout` or `/api/stripe/webhook`.

## Part 2: go live (when you're ready to charge)

Do these in order. Steps 1 to 5 change nothing for visitors yet.

1. **Vercel → upgrade the project's team to Pro.** Hobby is for non-commercial use only.
2. **Stripe → activate the account** for live payments (business details for Sorentini LLC, bank account for payouts). Under **Settings → Business → Public details**, set the Terms of service URL to `https://www.shakewise.app/terms` and the Privacy policy URL to `https://www.shakewise.app/privacy`.
3. **Stripe (live mode) → Product catalogue:** create *Shakewise Pro*, $29.00 USD, monthly, recurring. Copy its `price_…` id (a price id isn't secret).
4. **Stripe (live mode) → Developers → Webhooks → Add endpoint:**
   - URL: `https://www.shakewise.app/api/stripe/webhook`
   - Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
   - Reveal the signing secret (`whsec_…`) for the next step.
5. **Stripe (live mode) → Settings → Billing:**
   - **Customer portal:** allow cancelling and updating the card (same as in test mode).
   - **Subscriptions and emails:** turn on the email reminder before a free trial ends, and the receipts and failed-payment emails. A reminder is the honest thing to do with a card-up-front trial, and the card networks expect it.
6. **Vercel → Settings → Environment Variables (Production)**, typed in by you:
   - `STRIPE_SECRET_KEY` = the live `sk_live_…` key (mark Sensitive)
   - `STRIPE_WEBHOOK_SECRET` = the live `whsec_…` from step 4 (mark Sensitive)
   - `STRIPE_PRICE_ID` = the live `price_…` from step 3
   - `NEXT_PUBLIC_BILLING_ENABLED` = `true`
7. **Supabase → SQL Editor**, run: `update public.app_settings set inventory_requires_pro = true;`
8. **Vercel → Deployments → Redeploy** the latest production deployment, so the new variables are built in (`NEXT_PUBLIC_…` values only change on a new build).
9. **Real-card test:** start the trial with your own card. Check the badge, then in Stripe check that it's Trialing with $0 charged. Cancel it from Manage billing. (To test an actual charge, temporarily make a $1 live price, buy it, then refund it in Stripe.)
10. **Watch the first day:** Vercel logs for the webhook and checkout routes, and PostHog for `upgrade_clicked` (now with `trial: true`) and `checkout_returned`.

### Beta users

Everyone who used Shakewise during the beta keeps all their data. When billing turns on, their Pro features (inventory counts, exports, spec sheets, import, price alerts) lock until they start the same 30-day trial from any Upgrade button. Worth an email a week before, telling them the date and that the trial is free for 30 days.

### Rolling back

Set `NEXT_PUBLIC_BILLING_ENABLED` to `false` (or delete it), redeploy, and run `update public.app_settings set inventory_requires_pro = false;`. Everyone is back on the free beta; existing Stripe subscriptions keep running until you cancel them in Stripe.
