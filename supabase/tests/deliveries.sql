-- Checks the delivery privacy rules and the Pro switch (010_deliveries.sql) on a local Postgres.
-- Builds the same stand-in for Supabase as inventory_lock.sql, runs every migration, then acts
-- as two signed-in users. Run from the repo root:
--
--   createdb swtest2 && psql -d swtest2 -f supabase/tests/deliveries.sql
--
-- Expected, in order: "beta delivery ok"; user2_sees 0; errors for user 2 logging against user 1's
-- bottle, for zero units, and with the switch on but no Pro; "pro delivery ok"; then
-- deliveries_left 0 after the bottle is removed.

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
-- Supabase grants signed-in users access to tables like price_items by default (001 relies on it).
grant select, insert, update, delete on table public.price_items to authenticated;
insert into public.price_items (id, user_id, name, category, size_ml, cost)
  values ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000001', 'Buffalo Trace', 'spirit', 750, 27.75);

\set ON_ERROR_STOP 0
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
-- 1. beta: user 1 logs 6 bottles of their own bottle
insert into public.deliveries (price_item_id, units, vendor) values ('11111111-1111-4111-8111-111111111111', 6, 'Southern Glazer''s') returning 'beta delivery ok' as result;
-- 2. user 2 can't see it, or log against user 1's bottle
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002', false);
select count(*) as user2_sees from public.deliveries;
insert into public.deliveries (price_item_id, units) values ('11111111-1111-4111-8111-111111111111', 1) returning 'SHOULD NOT SAVE (not your bottle)' as result;
-- 3. zero or negative units are refused
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
insert into public.deliveries (price_item_id, units) values ('11111111-1111-4111-8111-111111111111', 0) returning 'SHOULD NOT SAVE (zero)' as result;
-- 4. billing on, not Pro: refused; with Pro: allowed
reset role; update public.app_settings set inventory_requires_pro = true; set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
insert into public.deliveries (price_item_id, units) values ('11111111-1111-4111-8111-111111111111', 2) returning 'SHOULD NOT SAVE (not Pro)' as result;
reset role;
insert into public.subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) values ('00000000-0000-0000-0000-000000000001','cus_1','sub_1','active');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
insert into public.deliveries (price_item_id, units) values ('11111111-1111-4111-8111-111111111111', 2) returning 'pro delivery ok' as result;
-- 5. removing the bottle removes its deliveries
delete from public.price_items where id = '11111111-1111-4111-8111-111111111111';
select count(*) as deliveries_left from public.deliveries;
