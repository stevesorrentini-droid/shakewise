-- Checks the venues migration (014_venues.sql) on a local Postgres: existing data moves into each
-- account's first venue, new accounts get one, and nobody can write into someone else's venue.
-- Builds the same stand-in for Supabase as the other tests, runs every migration, puts in data
-- the way it looks today, then runs 014 (twice). Run from the repo root:
--
--   createdb swtest3 && psql -d swtest3 -f supabase/tests/venues.sql
--
-- Expected, in order: venues_for_user1 1, all_moved t, sub_moved t; rerun_venues 1;
-- new_user_venue 1; "second venue ok"; "bottle in second venue ok"; user1_reads 2; errors for
-- user 2 adding a bottle to user 1's venue and for a delivery whose bottle is in another venue;
-- "pro in second venue only" t f; cascade_left 0.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, service_role;
grant execute on function auth.uid() to authenticated, service_role;
grant usage on schema public to authenticated, service_role, anon;
insert into auth.users values
  ('00000000-0000-0000-0000-000000000001', 'a@x.com'),
  ('00000000-0000-0000-0000-000000000002', 'b@x.com');

\set ON_ERROR_STOP 1
\ir ../001_price_items.sql
\ir ../002_cocktails.sql
\ir ../003_beer_and_formats.sql
\ir ../004_subscriptions.sql
\ir ../005_subscription_cancel_at.sql
\ir ../006_menu_prices.sql
\ir ../007_invoice_scans.sql
\ir ../008_report_emails.sql
\ir ../009_inventory.sql
\ir ../010_deliveries.sql
\ir ../011_cocktail_specs.sql
\ir ../012_house_made.sql
\ir ../013_batch_plans.sql
grant select, insert, update, delete on table public.price_items to authenticated;
grant select, insert, update, delete on table public.cocktails to authenticated;

-- User 1 as they are today: a bottle, a cocktail, a count, a delivery and Pro.
insert into public.price_items (id, user_id, name, category, size_ml, cost)
  values ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000001', 'Buffalo Trace', 'spirit', 750, 27.75);
insert into public.cocktails (id, user_id, name, ingredients)
  values ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000001', 'Old Fashioned', '[]');
insert into public.inventory_counts (user_id, lines) values ('00000000-0000-0000-0000-000000000001', '[]');
insert into public.deliveries (user_id, price_item_id, units) values ('00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 6);
insert into public.subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status)
  values ('00000000-0000-0000-0000-000000000001', 'cus_1', 'sub_1', 'active');

\ir ../014_venues.sql

-- 1. Everything of user 1's is in their one venue, Pro included.
select count(*) as venues_for_user1 from public.venues where user_id = '00000000-0000-0000-0000-000000000001';
select (select count(*) from public.price_items where venue_id is null) + (select count(*) from public.cocktails where venue_id is null)
     + (select count(*) from public.inventory_counts where venue_id is null) + (select count(*) from public.deliveries where venue_id is null) = 0
  and (select count(distinct venue_id) from public.price_items) = 1 as all_moved;
select venue_id = public.first_venue_of(user_id) as sub_moved from public.subscriptions where stripe_subscription_id = 'sub_1';

-- 2. Running it again changes nothing.
\ir ../014_venues.sql
select count(*) as rerun_venues from public.venues where user_id = '00000000-0000-0000-0000-000000000001';

-- 3. A new account gets its first venue.
insert into auth.users values ('00000000-0000-0000-0000-000000000003', 'c@x.com');
select count(*) as new_user_venue from public.venues where user_id = '00000000-0000-0000-0000-000000000003';

\set ON_ERROR_STOP 0
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
-- 4. User 1 opens a second bar and puts a bottle in it.
insert into public.venues (id, name) values ('33333333-3333-4333-8333-333333333333', 'Rooftop') returning 'second venue ok' as result;
insert into public.price_items (name, category, size_ml, cost, venue_id)
  values ('Campari', 'spirit', 1000, 31, '33333333-3333-4333-8333-333333333333') returning 'bottle in second venue ok' as result;
select count(*) as user1_reads from public.price_items;

-- 5. User 2 can't put anything in user 1's venue.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002', false);
insert into public.price_items (name, category, size_ml, cost, venue_id)
  values ('Sneaky', 'spirit', 750, 1, '33333333-3333-4333-8333-333333333333') returning 'SHOULD NOT SAVE (not your venue)' as result;

-- 6. A delivery's bottle has to be in the same venue.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
insert into public.deliveries (price_item_id, units, venue_id)
  values ('11111111-1111-4111-8111-111111111111', 1, '33333333-3333-4333-8333-333333333333') returning 'SHOULD NOT SAVE (bottle in another venue)' as result;

-- 7. Pro is per venue: with inventory locked to Pro, only the venue with the plan may count.
reset role; update public.app_settings set inventory_requires_pro = true;
update public.subscriptions set venue_id = '33333333-3333-4333-8333-333333333333' where stripe_subscription_id = 'sub_1';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
select public.inventory_allowed('33333333-3333-4333-8333-333333333333') as "pro in second venue only",
       public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as first_venue;

-- 8. Deleting a venue deletes its bottles.
delete from public.venues where id = '33333333-3333-4333-8333-333333333333';
select count(*) as cascade_left from public.price_items where name = 'Campari';
