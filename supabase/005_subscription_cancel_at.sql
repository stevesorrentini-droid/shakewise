-- Shakewise: remember WHEN a cancelled Pro plan stops.
-- Stripe's billing page records cancellations as a date (cancel_at) rather than the
-- older "cancel at period end" switch, so the app needs this column to show "Pro · ends ...".
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

alter table public.subscriptions add column if not exists cancel_at timestamptz;
