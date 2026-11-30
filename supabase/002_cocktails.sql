-- Shakewise: each account's cocktail specs, synced across devices.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.cocktails (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 120),
  -- Ingredient rows exactly as the cocktail builder keeps them (max 60 per drink).
  ingredients jsonb not null default '[]'::jsonb
    check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 60),
  sell_price numeric(10, 2) check (sell_price is null or (sell_price >= 0 and sell_price <= 100000)),
  target_pct numeric(5, 2) check (target_pct is null or (target_pct > 0 and target_pct < 100)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cocktails_user_id_idx on public.cocktails (user_id);

-- Uses the set_updated_at() function from 001_price_items.sql.
drop trigger if exists cocktails_set_updated_at on public.cocktails;
create trigger cocktails_set_updated_at
  before update on public.cocktails
  for each row execute function public.set_updated_at();

-- Signed-in users may use the table; the policies limit them to their own rows.
grant select, insert, update, delete on table public.cocktails to authenticated;

alter table public.cocktails enable row level security;

drop policy if exists "Read own cocktails" on public.cocktails;
create policy "Read own cocktails" on public.cocktails
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Add own cocktails" on public.cocktails;
create policy "Add own cocktails" on public.cocktails
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Edit own cocktails" on public.cocktails;
create policy "Edit own cocktails" on public.cocktails
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Delete own cocktails" on public.cocktails;
create policy "Delete own cocktails" on public.cocktails
  for delete to authenticated
  using ((select auth.uid()) = user_id);
