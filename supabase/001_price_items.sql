-- Shakewise: each venue's saved bottle prices (the master price list).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.price_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  category text not null check (category in ('spirit', 'wine', 'sake')),
  type text not null default '' check (char_length(type) <= 60),
  size_ml numeric not null check (size_ml > 0 and size_ml <= 20000),
  cost numeric(10, 2) not null check (cost >= 0 and cost <= 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists price_items_user_id_idx on public.price_items (user_id);

-- Keep updated_at current on every edit.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists price_items_set_updated_at on public.price_items;
create trigger price_items_set_updated_at
  before update on public.price_items
  for each row execute function public.set_updated_at();

-- Newer Supabase projects don't grant table access automatically.
-- Signed-in users may use the table; the policies below limit them to their own rows.
-- Signed-out visitors (anon) get no access at all.
grant select, insert, update, delete on table public.price_items to authenticated;

-- Row-level security: a signed-in user can only see and change their own rows.
alter table public.price_items enable row level security;

drop policy if exists "Read own price items" on public.price_items;
create policy "Read own price items" on public.price_items
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Add own price items" on public.price_items;
create policy "Add own price items" on public.price_items
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Edit own price items" on public.price_items;
create policy "Edit own price items" on public.price_items
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Delete own price items" on public.price_items;
create policy "Delete own price items" on public.price_items
  for delete to authenticated
  using ((select auth.uid()) = user_id);
