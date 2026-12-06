-- Shakewise: venues. One login can run several bars; each venue has its own bottles, cocktails
-- (and batches), inventory counts, deliveries and Pro plan. Every existing account becomes its
-- first venue, with all its data in it: nothing is lost or moved between people.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.
-- Safe to run twice.

create table if not exists public.venues (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- What was open last (a tab, Inventory or Batches), for the glance on The Pass.
  last_view text check (last_view is null or char_length(last_view) <= 20),
  last_active_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists venues_user_idx on public.venues (user_id, created_at);

drop trigger if exists venues_set_updated_at on public.venues;
create trigger venues_set_updated_at
  before update on public.venues
  for each row execute function public.set_updated_at();

grant select, insert, update, delete on table public.venues to authenticated;
alter table public.venues enable row level security;

drop policy if exists "Read own venues" on public.venues;
create policy "Read own venues" on public.venues
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Add own venues" on public.venues;
create policy "Add own venues" on public.venues
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Edit own venues" on public.venues;
create policy "Edit own venues" on public.venues
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Delete own venues" on public.venues;
create policy "Delete own venues" on public.venues
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Every account has at least one venue: existing accounts now, new ones as they sign up.
insert into public.venues (user_id, name)
select u.id, 'My venue' from auth.users u
where not exists (select 1 from public.venues v where v.user_id = u.id);

create or replace function public.create_first_venue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.venues (user_id, name) values (new.id, 'My venue');
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_venue on auth.users;
create trigger on_auth_user_created_venue
  after insert on auth.users
  for each row execute function public.create_first_venue();

-- Is this venue one of mine? Used by every table's rules below.
create or replace function public.my_venue(v uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.venues where id = v and user_id = (select auth.uid()));
$$;
grant execute on function public.my_venue(uuid) to authenticated;

-- The account's first venue: where existing rows go, and the default until a venue is picked.
create or replace function public.first_venue_of(u uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select id from public.venues where user_id = u order by created_at, id limit 1;
$$;

-- venue_id on each venue's data, filled in with the owner's first venue.
alter table public.price_items add column if not exists venue_id uuid references public.venues (id) on delete cascade;
alter table public.cocktails add column if not exists venue_id uuid references public.venues (id) on delete cascade;
alter table public.inventory_counts add column if not exists venue_id uuid references public.venues (id) on delete cascade;
alter table public.deliveries add column if not exists venue_id uuid references public.venues (id) on delete cascade;
update public.price_items set venue_id = public.first_venue_of(user_id) where venue_id is null;
update public.cocktails set venue_id = public.first_venue_of(user_id) where venue_id is null;
update public.inventory_counts set venue_id = public.first_venue_of(user_id) where venue_id is null;
update public.deliveries set venue_id = public.first_venue_of(user_id) where venue_id is null;
alter table public.price_items alter column venue_id set not null;
alter table public.cocktails alter column venue_id set not null;
alter table public.inventory_counts alter column venue_id set not null;
alter table public.deliveries alter column venue_id set not null;
create index if not exists price_items_venue_idx on public.price_items (venue_id);
create index if not exists cocktails_venue_idx on public.cocktails (venue_id);
create index if not exists inventory_counts_venue_idx on public.inventory_counts (venue_id, counted_at desc);
create index if not exists deliveries_venue_idx on public.deliveries (venue_id, received_at desc);

-- Pro is per venue. A venue can have an old, cancelled subscription and a new one, so the
-- subscription id is the key now, not the person.
alter table public.subscriptions add column if not exists venue_id uuid references public.venues (id) on delete set null;
update public.subscriptions set venue_id = public.first_venue_of(user_id) where venue_id is null;
alter table public.subscriptions drop constraint if exists subscriptions_pkey;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.subscriptions'::regclass and contype = 'p') then
    alter table public.subscriptions add primary key (stripe_subscription_id);
  end if;
end $$;
create index if not exists subscriptions_user_idx on public.subscriptions (user_id);
create index if not exists subscriptions_venue_idx on public.subscriptions (venue_id);

-- Inventory's Pro switch, per venue.
create or replace function public.inventory_allowed(v uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce((select s.inventory_requires_pro from public.app_settings s where s.id), false)
      or exists (
        select 1 from public.subscriptions sub
        where sub.venue_id = v
          and sub.user_id = (select auth.uid())
          and sub.status in ('active', 'trialing', 'past_due')
      );
$$;
revoke all on function public.inventory_allowed(uuid) from public;
grant execute on function public.inventory_allowed(uuid) to authenticated;

-- Writing needs a venue of your own (reading stays "your rows only").
drop policy if exists "Add own price items" on public.price_items;
create policy "Add own price items" on public.price_items
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));
drop policy if exists "Edit own price items" on public.price_items;
create policy "Edit own price items" on public.price_items
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Add own cocktails" on public.cocktails;
create policy "Add own cocktails" on public.cocktails
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));
drop policy if exists "Edit own cocktails" on public.cocktails;
create policy "Edit own cocktails" on public.cocktails
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id));

drop policy if exists "Add own counts" on public.inventory_counts;
create policy "Add own counts" on public.inventory_counts
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id) and public.inventory_allowed(venue_id));
drop policy if exists "Edit own counts" on public.inventory_counts;
create policy "Edit own counts" on public.inventory_counts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.my_venue(venue_id) and public.inventory_allowed(venue_id));

-- A delivery is for a bottle on the same venue's price list.
drop policy if exists "Add own deliveries" on public.deliveries;
create policy "Add own deliveries" on public.deliveries
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.my_venue(venue_id)
    and public.inventory_allowed(venue_id)
    and exists (
      select 1 from public.price_items p
      where p.id = price_item_id and p.user_id = (select auth.uid()) and p.venue_id = deliveries.venue_id
    )
  );
