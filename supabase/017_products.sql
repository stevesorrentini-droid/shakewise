-- Which app each subscription is for. Searwise (the kitchen app) sells from the same Stripe account,
-- and this app's Stripe webhook records its subscriptions here too. Safe to run more than once.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run, BEFORE the code that writes `product`.
--
--   shakewise  Shakewise Pro ($29). Rows with no product are from before Searwise: Shakewise.
--   searwise   Searwise Pro ($49). Doesn't give Shakewise Pro.
--   bundle     both apps ($69).
--
-- Searwise's own 006_billing.sql adds the same column (whichever runs first adds it).

alter table public.subscriptions
  add column if not exists product text;

do $$ begin
  alter table public.subscriptions
    add constraint subscriptions_product_check check (product is null or product in ('shakewise', 'searwise', 'bundle'));
exception when duplicate_object then null; end $$;

-- Shakewise inventory: as in 015_launch.sql, but a Searwise-only subscription doesn't count.
create or replace function public.inventory_allowed(v uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce(
        (select s.inventory_requires_pro or (s.pro_required_from is not null and now() >= s.pro_required_from)
           from public.app_settings s where s.id),
        false)
      or exists (
        select 1 from public.subscriptions sub
        where sub.venue_id = v
          and sub.user_id = (select auth.uid())
          and sub.status in ('active', 'trialing', 'past_due')
          and (sub.product is null or sub.product in ('shakewise', 'bundle'))
      )
      or exists (
        select 1 from public.pro_codes c
        where c.redeemed_by = (select auth.uid())
          and c.pro_until > now()
      );
$$;
revoke all on function public.inventory_allowed(uuid) from public;
grant execute on function public.inventory_allowed(uuid) to authenticated;
