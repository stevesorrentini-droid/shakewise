-- Checks the launch rules (015_launch.sql) on a local Postgres: the beta's end date locks counting
-- to Pro, a Pro code opens it for every venue on its account and only until its last day, people
-- only ever see their own code, and the feedback and welcome tables are closed to the browser.
-- Builds the same stand-in for Supabase as the other scripts, runs every migration, then acts as
-- two signed-in users. Run from the repo root:
--
--   createdb swtest4 && psql -d swtest4 -f supabase/tests/launch.sql
--
-- Expected, in order: server_grants t; during_beta t; still_beta_before_date t; after_date_without_pro f;
-- with_code_first_venue t and with_code_second_venue t; user2_without_code f; user1_sees_codes 1
-- and user2_sees_codes 0; an error for user 2 using a code from the browser, then
-- user2_codes_after_trying 0; code_expired f;
-- searwise_only f; bundle t; no_product_is_shakewise t; an error for a made-up product;
-- then errors reading feedback and welcome_emails, and writing feedback, from the browser.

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
\ir ../014_venues.sql
\ir ../015_launch.sql
-- Running it twice changes nothing.
\ir ../015_launch.sql
\ir ../016_launch_grants.sql

-- The server's role can read and use what its routes need (the Pro code, welcome and feedback routes).
select has_table_privilege('service_role', 'public.pro_codes', 'select, update')
   and has_table_privilege('service_role', 'public.welcome_emails', 'select, insert, delete')
   and has_table_privilege('service_role', 'public.feedback', 'select, insert') as server_grants;

-- User 1 runs two bars.
insert into public.venues (id, user_id, name) values ('33333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000001', 'Rooftop');

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
-- 1. The beta: everyone may count.
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as during_beta;

-- 2. The end date is set but hasn't come: still the beta.
reset role; update public.app_settings set pro_required_from = now() + interval '1 day';
set role authenticated;
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as still_beta_before_date;

-- 3. The date has passed: Pro only.
reset role; update public.app_settings set pro_required_from = now() - interval '1 minute';
set role authenticated;
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as after_date_without_pro;

-- 4. User 1 used a code (the server writes it): both venues are open.
reset role;
insert into public.pro_codes (code, label, redeemed_by, redeemed_at, pro_until)
  values ('SW-TEST-0001', 'Tester A', '00000000-0000-0000-0000-000000000001', now(), now() + interval '30 days');
insert into public.pro_codes (code, label) values ('SW-TEST-0002', 'Tester B');
set role authenticated;
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as with_code_first_venue,
       public.inventory_allowed('33333333-3333-4333-8333-333333333333') as with_code_second_venue;
select count(*) as user1_sees_codes from public.pro_codes;

-- 5. User 2 has no code, sees nobody else's, and can't use one from the browser.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002', false);
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000002')) as user2_without_code;
select count(*) as user2_sees_codes from public.pro_codes;
\set ON_ERROR_STOP 0
update public.pro_codes set redeemed_by = '00000000-0000-0000-0000-000000000002', pro_until = now() + interval '1 year' where code = 'SW-TEST-0002';
select count(*) as user2_codes_after_trying from public.pro_codes;

-- 6. A code stops on its last day.
reset role; update public.pro_codes set pro_until = now() - interval '1 second' where code = 'SW-TEST-0001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as code_expired;

-- 6b. Searwise shares the subscriptions table (017_products.sql): a Searwise-only plan doesn't
-- open Shakewise inventory; the both-apps plan and old rows with no product do.
reset role;
\ir ../017_products.sql
\ir ../017_products.sql
insert into public.subscriptions (user_id, venue_id, stripe_customer_id, stripe_subscription_id, status, product)
  values ('00000000-0000-0000-0000-000000000001', public.first_venue_of('00000000-0000-0000-0000-000000000001'), 'cus_1', 'sub_kitchen', 'active', 'searwise');
set role authenticated;
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as searwise_only;
reset role; update public.subscriptions set product = 'bundle' where stripe_subscription_id = 'sub_kitchen';
set role authenticated;
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as bundle;
reset role; update public.subscriptions set product = null where stripe_subscription_id = 'sub_kitchen';
set role authenticated;
select public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000001')) as no_product_is_shakewise;
reset role; update public.subscriptions set product = 'cocktails' where stripe_subscription_id = 'sub_kitchen';
set role authenticated;

-- 7. Feedback and the welcome log are only for the server. (On Supabase the browser role can
-- reach every table, so row-level security with no policies is what keeps them closed there.)
select count(*) from public.feedback;
select count(*) from public.welcome_emails;
insert into public.feedback (message) values ('from the browser');
