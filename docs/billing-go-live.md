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

## Part 2: go live on January 1, 2027

The beta ends at **midnight Eastern on January 1, 2027**, and billing switches on by itself at that moment. Do steps 1 to 8 **by December 30** so it can. Until midnight they change nothing for visitors: everyone stays on the free beta.

Do these in order.

1. **Vercel → upgrade the project's team to Pro.** Hobby is for non-commercial use only.
2. **Stripe → activate the account** for live payments as an **individual / sole proprietor** (Steven Sorrentini, doing business as Shakewise; your SSN, and your bank account for payouts). Set the public business name and the card statement name to **SHAKEWISE**. Under **Settings → Business → Public details**, set the Terms of service URL to `https://www.shakewise.app/terms` and the Privacy policy URL to `https://www.shakewise.app/privacy`.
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
   - `NEXT_PUBLIC_BILLING_STARTS` = `2027-01-01T05:00:00Z` (midnight Eastern). Billing switches on at that moment by itself. (`NEXT_PUBLIC_BILLING_ENABLED` = `true` would switch it on right away instead; don't set it.)
7. **Supabase → SQL Editor**, run: `update public.app_settings set pro_required_from = '2027-01-01 05:00:00+00';` The database starts asking for Pro to save counts at the same moment.
8. **Vercel → Deployments → Redeploy** the latest production deployment, so the new variables are built in (`NEXT_PUBLIC_…` values only change on a new build).
9. **Real-card test, before the 1st:** open `https://www.shakewise.app/?billing=preview` (only your browser sees billing), start the trial with your own card, check the badge, and in Stripe check that it's Trialing with $0 charged. Cancel it from Manage billing, then `?billing=off`. These are live keys now: it's a real card, but nothing is charged during the trial. (To test an actual charge, temporarily make a $1 live price, buy it, then refund it in Stripe.)
10. **Watch the first day:** Vercel logs for the webhook and checkout routes, and PostHog for `upgrade_clicked` (now with `trial: true`) and `checkout_returned`.

### Beta users

Everyone who used Shakewise during the beta keeps all their data. The plan badge already says the beta runs until Jan 1. When billing turns on, their Pro features (inventory counts, exports, spec sheets, import, price alerts) lock until they start the same 30-day trial from any Upgrade button, or use a Pro code. Email them around December 24 with the date and that the trial is free for 30 days.

## Pro codes (30 days of Pro, no card)

A code gives one account Pro for 30 days with no card and no Stripe. Used during the beta, the 30 days start on January 1, so they're never spent while everything is free. One code per account, and each code works once.

**Add codes:** Supabase → SQL Editor. Keep codes out of this repo (it's public); make them in the SQL Editor only.

```sql
insert into public.pro_codes (code, label, days) values
  ('SW-NAME-1234', 'Who it''s for', 30);
```

Codes are capital letters, numbers and dashes. People can type them under **Have a code?** (under the plan badge once signed in), or open a link that adds it for them after they sign in: `https://www.shakewise.app/?code=SW-NAME-1234`.

**See who used them:** `select code, label, redeemed_at, pro_until from public.pro_codes order by created_at;`

**Give someone more time:** `update public.pro_codes set pro_until = pro_until + interval '30 days' where code = 'SW-NAME-1234';`

## The welcome email and feedback

- **Welcome email:** sent once to every account made from December 7, 2026 on, from `Steven at Shakewise <steven@shakewise.app>`, with replies going to stevesorrentini@gmail.com. It uses the same Resend setup as the menu report. To change the sender, set `WELCOME_FROM_EMAIL` in Vercel. A Gmail Reply-To on mail from shakewise.app counts against it with spam filters, so once steven@shakewise.app forwards to your Gmail (Namecheap → Domain → Redirect Email), set `REPLY_TO_EMAIL` to `steven@shakewise.app` in Vercel and redeploy.
- **Feedback button:** at the bottom of every page. Each note is saved (Supabase → Table Editor → `feedback`) and emailed to stevesorrentini@gmail.com, with Reply going straight to the sender when they left an address. To send them somewhere else, set `FEEDBACK_TO_EMAIL` in Vercel.

## Rolling back

Delete `NEXT_PUBLIC_BILLING_STARTS` (and `NEXT_PUBLIC_BILLING_ENABLED`, if set), redeploy, and run `update public.app_settings set pro_required_from = null, inventory_requires_pro = false;`. Everyone is back on the free beta; existing Stripe subscriptions keep running until you cancel them in Stripe.
