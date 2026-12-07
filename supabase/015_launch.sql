-- Shakewise: launch. The beta ends on a set date, Pro codes (30 days of Pro, no card),
-- the welcome email (sent once per account) and in-app feedback.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.
-- Safe to run twice. Nothing changes for anyone until a date or a code is set.

-- 1. The beta's end. When pro_required_from is set and has passed, saving inventory counts needs
-- Pro, the same as inventory_requires_pro = true. Set it once live payments are ready:
--   update public.app_settings set pro_required_from = '2027-01-01 05:00:00+00';  -- midnight Eastern
alter table public.app_settings add column if not exists pro_required_from timestamptz;

-- 2. Pro codes. Each code gives one account Pro for `days` days, with no card. The days start when
-- the code is used, or when the beta ends if it's used during the beta. Codes are added by hand in
-- the SQL Editor (see docs/billing-go-live.md) and used through /api/pro-code, never written by the browser.
create table if not exists public.pro_codes (
  code text primary key check (code = upper(code) and char_length(code) between 4 and 40),
  -- Who it's for, for your own reference.
  label text not null default '' check (char_length(label) <= 120),
  days integer not null default 30 check (days between 1 and 365),
  redeemed_by uuid references auth.users (id) on delete set null,
  redeemed_at timestamptz,
  pro_until timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pro_codes_redeemed_by_idx on public.pro_codes (redeemed_by);

grant select on table public.pro_codes to authenticated;
alter table public.pro_codes enable row level security;
drop policy if exists "Read own code" on public.pro_codes;
create policy "Read own code" on public.pro_codes
  for select to authenticated using ((select auth.uid()) = redeemed_by);

-- 3. Saving counts (per venue, as in 014): allowed during the beta, with a live subscription for
-- that venue, or with an unexpired code (a code covers every venue on the account).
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
      )
      or exists (
        select 1 from public.pro_codes c
        where c.redeemed_by = (select auth.uid())
          and c.pro_until > now()
      );
$$;
revoke all on function public.inventory_allowed(uuid) from public;
grant execute on function public.inventory_allowed(uuid) to authenticated;

-- 4. The welcome email: one row per account it was sent (or skipped) for, so it goes out once.
create table if not exists public.welcome_emails (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sent boolean not null,
  created_at timestamptz not null default now()
);
alter table public.welcome_emails enable row level security;
-- No policies: only the server (secret key) reads and writes it.

-- 5. Feedback from the in-app button. Also emailed to you as it arrives.
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  email text check (email is null or char_length(email) <= 200),
  message text not null check (char_length(btrim(message)) between 3 and 2000),
  -- Where it was sent from: the page tab or tool that was open.
  context text not null default '' check (char_length(context) <= 120),
  -- A one-way hash of the sender's network address, only to limit how often one sender can post.
  sender text not null default '' check (char_length(sender) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists feedback_sender_idx on public.feedback (sender, created_at);
alter table public.feedback enable row level security;
-- No policies: only the server (secret key) reads and writes it. Read it in Table Editor -> feedback.
