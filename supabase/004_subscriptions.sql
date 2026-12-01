-- Shakewise: who is on Shakewise Pro. Written only by the Stripe webhook (server, secret key);
-- each signed-in user can read their own row and nothing else.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the payments code.

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id text not null,
  stripe_subscription_id text not null unique,
  -- Stripe's status: active, trialing, past_due, canceled, unpaid, incomplete, ...
  status text not null,
  price_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_customer_idx on public.subscriptions (stripe_customer_id);

-- Uses the set_updated_at() function from 001_price_items.sql.
drop trigger if exists subscriptions_set_updated_at on public.subscriptions;
create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- Signed-in users can only read. The server (secret key = service_role) writes.
grant select on table public.subscriptions to authenticated;
grant select, insert, update, delete on table public.subscriptions to service_role;

alter table public.subscriptions enable row level security;

drop policy if exists "Read own subscription" on public.subscriptions;
create policy "Read own subscription" on public.subscriptions
  for select to authenticated
  using ((select auth.uid()) = user_id);
