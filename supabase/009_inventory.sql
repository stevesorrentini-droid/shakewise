-- Shakewise: inventory counts, par levels, and the switch that makes inventory a Pro feature.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

-- How many of each bottle, keg or case to keep on hand. Below it, the order list says how many to buy.
alter table public.price_items
  add column if not exists par numeric check (par is null or (par >= 0 and par <= 10000));

-- One row per count. Each line keeps the bottle's name, size and cost as they were that day,
-- so an old count's value doesn't change when a price changes later.
create table if not exists public.inventory_counts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  counted_at timestamptz not null default now(),
  note text not null default '' check (char_length(note) <= 500),
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 2000),
  -- Drinks sold since the previous count, for variance.
  sales jsonb not null default '[]'::jsonb
    check (jsonb_typeof(sales) = 'array' and jsonb_array_length(sales) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inventory_counts_user_idx on public.inventory_counts (user_id, counted_at desc);

drop trigger if exists inventory_counts_set_updated_at on public.inventory_counts;
create trigger inventory_counts_set_updated_at
  before update on public.inventory_counts
  for each row execute function public.set_updated_at();

-- The Pro switch. While inventory_requires_pro is false (the beta), every signed-in account can
-- count. When billing goes live, run:
--   update public.app_settings set inventory_requires_pro = true;
-- and only Pro accounts can save new counts. Old counts stay readable either way.
create table if not exists public.app_settings (
  id boolean primary key default true check (id),
  inventory_requires_pro boolean not null default false
);
insert into public.app_settings (id) values (true) on conflict (id) do nothing;
grant select on table public.app_settings to authenticated;
alter table public.app_settings enable row level security;
drop policy if exists "Anyone signed in can read settings" on public.app_settings;
create policy "Anyone signed in can read settings" on public.app_settings
  for select to authenticated using (true);

-- True when this account may save counts: the switch is off, or they're on Pro.
create or replace function public.inventory_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce((select s.inventory_requires_pro from public.app_settings s where s.id), false)
      or exists (
        select 1 from public.subscriptions sub
        where sub.user_id = (select auth.uid())
          and sub.status in ('active', 'trialing', 'past_due')
      );
$$;
revoke all on function public.inventory_allowed() from public;
grant execute on function public.inventory_allowed() to authenticated;

grant select, insert, update, delete on table public.inventory_counts to authenticated;
alter table public.inventory_counts enable row level security;

drop policy if exists "Read own counts" on public.inventory_counts;
create policy "Read own counts" on public.inventory_counts
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Add own counts" on public.inventory_counts;
create policy "Add own counts" on public.inventory_counts
  for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.inventory_allowed()));

drop policy if exists "Edit own counts" on public.inventory_counts;
create policy "Edit own counts" on public.inventory_counts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and (select public.inventory_allowed()));

drop policy if exists "Delete own counts" on public.inventory_counts;
create policy "Delete own counts" on public.inventory_counts
  for delete to authenticated
  using ((select auth.uid()) = user_id);
