-- Checks the inventory privacy rules and the Pro switch (009_inventory.sql) on a local Postgres.
-- It builds a small stand-in for Supabase (roles, auth.users, auth.uid()), runs every migration,
-- then acts as two signed-in users. Run from the repo root:
--
--   createdb swtest && psql -d swtest -f supabase/tests/inventory_lock.sql
--
-- Expected, in order: "beta insert ok"; user2_sees 0; an error trying to flip the switch, then
-- still_false f; a row-level security error (switch on, not Pro); user1_still_reads_old_counts 1;
-- "pro insert ok"; then errors for a canceled plan, lines that aren't a list, saving as someone
-- else, and a negative par.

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

-- The checks: errors here are expected, so keep going after each one.
\set ON_ERROR_STOP 0
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
-- 1. beta (switch off): user 1 can save a count
insert into public.inventory_counts (lines) values ('[{"itemId":"a"}]') returning 'beta insert ok' as result;
-- 2. user 2 can't see user 1's count
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002', false);
select count(*) as user2_sees from public.inventory_counts;
-- 3. nobody signed in can flip the switch
update public.app_settings set inventory_requires_pro = true;
select inventory_requires_pro as still_false from public.app_settings;
reset role;
-- 4. billing goes live (run by the owner in the SQL editor)
update public.app_settings set inventory_requires_pro = true;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
insert into public.inventory_counts (lines) values ('[]') returning 'SHOULD NOT SAVE' as result;
select count(*) as user1_still_reads_old_counts from public.inventory_counts;
-- 5. user 1 pays (written by the server, like the Stripe webhook)
reset role;
insert into public.subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status) values ('00000000-0000-0000-0000-000000000001','cus_1','sub_1','active');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
insert into public.inventory_counts (lines) values ('[]') returning 'pro insert ok' as result;
-- 6. a canceled plan locks new counts again
reset role; update public.subscriptions set status='canceled'; set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
insert into public.inventory_counts (lines) values ('[]') returning 'SHOULD NOT SAVE' as result;
-- 7. junk is refused by the table itself
reset role; update public.app_settings set inventory_requires_pro = false; set role authenticated;
insert into public.inventory_counts (lines) values ('{"not":"an array"}') returning 'SHOULD NOT SAVE' as result;
insert into public.inventory_counts (user_id, lines) values ('00000000-0000-0000-0000-000000000002','[]') returning 'SHOULD NOT SAVE (other user)' as result;
-- 8. par check
reset role;
insert into public.price_items (user_id,name,category,size_ml,cost,par) values ('00000000-0000-0000-0000-000000000001','x','spirit',750,10,-1);
