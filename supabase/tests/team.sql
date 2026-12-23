-- Checks team access (019_team_access.sql, 020_new_venue_fix.sql) counts in progress (021_count_drafts.sql) and Invoices & sales (023_upload_history.sql, 024_upload_history_backfill.sql, 025_invoice_date.sql, 026_edit_invoice_date.sql, 028_dated_deliveries.sql) and the Waste log (027_waste_log.sql) batches on counts (029_count_batches.sql) and menu lists (030_menu_lists.sql) on a local Postgres: invite links, the three roles, and
-- that nobody outside a venue sees or changes anything in it. Builds the same stand-in for Supabase
-- as the other scripts, runs every migration (019 twice), then acts as four signed-in people:
--   1 owns "Main Bar"   2 joins it as Manager   3 joins it as Staff   4 is not in it.
-- Run from the repo root:
--
--   createdb swtest5 && psql -d swtest5 -f supabase/tests/team.sql
--
-- Every check prints a column whose value should be t. The last line counts any f: failures 0.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, service_role, anon;
grant execute on function auth.uid() to authenticated, service_role, anon;
grant usage on schema public to authenticated, service_role, anon;
insert into auth.users values
  ('00000000-0000-0000-0000-000000000001', 'owner@x.com'),
  ('00000000-0000-0000-0000-000000000002', 'manager@x.com'),
  ('00000000-0000-0000-0000-000000000003', 'staff@x.com'),
  ('00000000-0000-0000-0000-000000000004', 'outsider@x.com');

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
\ir ../016_launch_grants.sql
\ir ../017_products.sql
\ir ../018_server_venue_grants.sql
\ir ../019_team_access.sql
-- Running it twice changes nothing.
\ir ../019_team_access.sql
\ir ../020_new_venue_fix.sql
-- Running 019 again after 020 must not undo the fix (it did once, on the live database).
\ir ../019_team_access.sql
\ir ../021_count_drafts.sql
\ir ../021_count_drafts.sql
\ir ../023_upload_history.sql
\ir ../023_upload_history.sql

-- Results, and a way to check "this is refused" without stopping the script.
create table public.results (n serial, name text, ok boolean);
grant select, insert on public.results to authenticated, anon;
grant usage on sequence public.results_n_seq to authenticated, anon;
create function public.refused(stmt text) returns boolean language plpgsql as $$
begin
  execute stmt;
  return false;
exception when others then
  return true;
end $$;
grant execute on function public.refused(text) to authenticated, anon;
create function public.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || n, false);
$$;
grant execute on function public.as_user(int) to authenticated, anon;

-- Each account got its own first venue. Person 1's is renamed Main Bar and given a bottle,
-- a cocktail and a count.
update public.venues set name = 'Main Bar', id = '11111111-1111-4111-8111-111111111111'
  where user_id = '00000000-0000-0000-0000-000000000001';
insert into public.price_items (id, user_id, venue_id, name, category, size_ml, cost)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 'Buffalo Trace', 'spirit', 750, 27.75);
insert into public.cocktails (id, user_id, venue_id, name, ingredients)
  values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 'Old Fashioned', '[]');
insert into public.inventory_counts (id, user_id, venue_id, lines)
  values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', '[]');
insert into public.results (name, ok) select 'grants for the server', has_table_privilege('service_role', 'public.venue_members', 'select, insert, update, delete')
  and has_table_privilege('service_role', 'public.venue_invites', 'select, insert, delete');

-- 1. Before any invite, person 4 sees nothing of Main Bar and can't write into it.
set role authenticated;
select public.as_user(4);
insert into public.results (name, ok) values
  ('outsider sees no venue', (select count(*) from public.venues where id = '11111111-1111-4111-8111-111111111111') = 0),
  ('outsider sees no bottles', (select count(*) from public.price_items where venue_id = '11111111-1111-4111-8111-111111111111') = 0),
  ('outsider sees no counts', (select count(*) from public.inventory_counts where venue_id = '11111111-1111-4111-8111-111111111111') = 0),
  ('outsider role is null', public.venue_role('11111111-1111-4111-8111-111111111111') is null),
  ('outsider cannot add a bottle', public.refused($$insert into public.price_items (name, category, size_ml, cost, venue_id) values ('Sneaky', 'spirit', 750, 1, '11111111-1111-4111-8111-111111111111')$$)),
  ('outsider cannot make an invite', public.refused($$insert into public.venue_invites (venue_id, role) values ('11111111-1111-4111-8111-111111111111', 'manager')$$)),
  ('outsider cannot join without a link', public.refused($$insert into public.venue_members (venue_id, user_id, role) values ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000004', 'manager')$$)),
  -- The app adds a venue and reads the new row back in one request (020_new_venue_fix.sql).
  ('anyone can add a venue of their own', not public.refused($$insert into public.venues (user_id, name) values ('00000000-0000-0000-0000-000000000004', 'Second bar') returning id, name$$));

-- 2. The owner makes a Manager link and a Staff link.
select public.as_user(1);
insert into public.venue_invites (token, venue_id, role) values ('managerlink', '11111111-1111-4111-8111-111111111111', 'manager');
insert into public.venue_invites (token, venue_id, role) values ('stafflink', '11111111-1111-4111-8111-111111111111', 'staff');
insert into public.venue_invites (venue_id, role) values ('11111111-1111-4111-8111-111111111111', 'staff');
insert into public.results (name, ok) values
  ('owner role', public.venue_role('11111111-1111-4111-8111-111111111111') = 'owner'),
  ('owner sees the three links', (select count(*) from public.venue_invites) = 3),
  ('a new link gets a 32-character random token', exists (select 1 from public.venue_invites where token not in ('managerlink', 'stafflink') and token ~ '^[0-9a-f]{32}$'));

-- 3. Signed out, a link shows only the venue's name and the role.
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
insert into public.results (name, ok) values
  ('preview signed out', (select venue_name = 'Main Bar' and role = 'staff' and not expired from public.invite_preview('stafflink'))),
  ('preview of a bad link is empty', (select count(*) from public.invite_preview('nope')) = 0),
  ('signed out cannot accept', public.refused($$select * from public.accept_venue_invite('stafflink')$$));
reset role;
set role authenticated;

-- 4. Person 2 joins as Manager, person 3 as Staff. A made-up link does nothing.
select public.as_user(2);
insert into public.results (name, ok) values
  ('manager joins', (select role = 'manager' and venue_name = 'Main Bar' from public.accept_venue_invite('managerlink'))),
  ('bad link refused', public.refused($$select * from public.accept_venue_invite('nope')$$));
select public.as_user(3);
insert into public.results (name, ok) values ('staff joins', (select role = 'staff' from public.accept_venue_invite('stafflink')));
-- Opening the Staff link again, or the owner opening their own link, changes nothing.
insert into public.results (name, ok) values ('staff joins twice, still one row', (select role = 'staff' from public.accept_venue_invite('stafflink')));
select public.as_user(1);
insert into public.results (name, ok) values
  ('owner opening own link stays owner', (select role = 'owner' from public.accept_venue_invite('managerlink'))),
  ('team is owner, manager, staff', (select array_agg(role order by ord) = array['owner', 'manager', 'staff'] from (select role, row_number() over () as ord from public.venue_team('11111111-1111-4111-8111-111111111111')) t)),
  ('team shows emails', (select email from public.venue_team('11111111-1111-4111-8111-111111111111') where role = 'staff') = 'staff@x.com');
reset role;
insert into public.results (name, ok) select 'two members', count(*) = 2 from public.venue_members;
set role authenticated;

-- 5. The Manager: sees everything, changes bottles and cocktails, invites Staff only, can't delete
-- the venue, change its owner, or change roles.
select public.as_user(2);
insert into public.results (name, ok) values
  ('manager sees Main Bar and their own venue', (select count(*) from public.venues) = 2),
  ('manager sees the bottle', (select count(*) from public.price_items where venue_id = '11111111-1111-4111-8111-111111111111') = 1),
  ('manager sees the count', (select count(*) from public.inventory_counts where venue_id = '11111111-1111-4111-8111-111111111111') = 1),
  ('manager edits a price', not public.refused($$update public.price_items set cost = 28.50 where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$)),
  ('manager adds a bottle', not public.refused($$insert into public.price_items (name, category, size_ml, cost, venue_id) values ('Campari', 'spirit', 1000, 31, '11111111-1111-4111-8111-111111111111')$$)),
  ('manager adds a cocktail', not public.refused($$insert into public.cocktails (id, name, ingredients, venue_id) values ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'Daiquiri', '[]', '11111111-1111-4111-8111-111111111111')$$)),
  ('manager edits a cocktail', not public.refused($$update public.cocktails set name = 'Old Fashioned (house)' where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'$$)),
  ('manager renames the venue', not public.refused($$update public.venues set name = 'Main Bar & Lounge' where id = '11111111-1111-4111-8111-111111111111'$$)),
  ('manager invites staff', not public.refused($$insert into public.venue_invites (token, venue_id, role) values ('frommanager', '11111111-1111-4111-8111-111111111111', 'staff')$$)),
  ('manager cannot invite a manager', public.refused($$insert into public.venue_invites (venue_id, role) values ('11111111-1111-4111-8111-111111111111', 'manager')$$)),
  ('manager cannot take the venue', public.refused($$update public.venues set user_id = '00000000-0000-0000-0000-000000000002' where id = '11111111-1111-4111-8111-111111111111'$$));
update public.venue_members set role = 'manager' where user_id = '00000000-0000-0000-0000-000000000003';
delete from public.venues where id = '11111111-1111-4111-8111-111111111111';
reset role;
insert into public.results (name, ok) values
  ('price changed by manager', (select cost from public.price_items where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') = 28.50),
  ('owner still owns it', (select user_id from public.venues where id = '11111111-1111-4111-8111-111111111111') = '00000000-0000-0000-0000-000000000001'),
  ('staff still staff after manager tried', (select role from public.venue_members where user_id = '00000000-0000-0000-0000-000000000003') = 'staff'),
  ('manager could not delete the venue', (select count(*) from public.venues where id = '11111111-1111-4111-8111-111111111111') = 1);
set role authenticated;

-- 6. Staff: sees everything, counts, fixes their own count, and changes nothing else.
select public.as_user(3);
insert into public.results (name, ok) values
  ('staff role', public.venue_role('11111111-1111-4111-8111-111111111111') = 'staff'),
  ('staff sees the bottles', (select count(*) from public.price_items where venue_id = '11111111-1111-4111-8111-111111111111') = 2),
  ('staff sees the cocktails', (select count(*) from public.cocktails where venue_id = '11111111-1111-4111-8111-111111111111') = 2),
  ('staff cannot see invite links', (select count(*) from public.venue_invites) = 0),
  ('staff counts', not public.refused($$insert into public.inventory_counts (id, venue_id, lines) values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '11111111-1111-4111-8111-111111111111', '[]')$$)),
  ('staff fixes their own count', not public.refused($$update public.inventory_counts set note = 'recount' where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'$$)),
  ('staff cannot add a bottle', public.refused($$insert into public.price_items (name, category, size_ml, cost, venue_id) values ('Nope', 'spirit', 750, 1, '11111111-1111-4111-8111-111111111111')$$)),
  ('staff cannot add a cocktail', public.refused($$insert into public.cocktails (id, name, ingredients, venue_id) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'Nope', '[]', '11111111-1111-4111-8111-111111111111')$$)),
  ('staff cannot make an invite', public.refused($$insert into public.venue_invites (venue_id, role) values ('11111111-1111-4111-8111-111111111111', 'staff')$$)),
  ('staff cannot add a delivery', public.refused($$insert into public.deliveries (price_item_id, units, venue_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, '11111111-1111-4111-8111-111111111111')$$));
-- Refused by the rules without an error (no rows match): checked after, as the server.
update public.price_items set cost = 1 where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.cocktails set name = 'Changed by staff' where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
update public.inventory_counts set note = 'staff was here' where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
delete from public.inventory_counts where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
delete from public.price_items where venue_id = '11111111-1111-4111-8111-111111111111';
delete from public.venue_members where user_id = '00000000-0000-0000-0000-000000000002';
update public.venues set name = 'Staff Bar' where id = '11111111-1111-4111-8111-111111111111';
reset role;
insert into public.results (name, ok) values
  ('price untouched by staff', (select cost from public.price_items where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') = 28.50),
  ('cocktail untouched by staff', (select name from public.cocktails where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') = 'Old Fashioned (house)'),
  ('owner count untouched by staff', (select note from public.inventory_counts where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc') = ''),
  ('bottles not deleted by staff', (select count(*) from public.price_items where venue_id = '11111111-1111-4111-8111-111111111111') = 2),
  ('staff could not remove the manager', (select count(*) from public.venue_members) = 2),
  ('staff could not rename', (select name from public.venues where id = '11111111-1111-4111-8111-111111111111') = 'Main Bar & Lounge'),
  ('staff count saved as theirs', (select user_id from public.inventory_counts where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') = '00000000-0000-0000-0000-000000000003');
set role authenticated;

-- 6b. A count in progress (021_count_drafts.sql): each person's own, in a venue they're in; nobody else sees it.
set role authenticated;
select public.as_user(3);
insert into public.count_drafts (user_id, venue_id, draft)
  values ('00000000-0000-0000-0000-000000000003', '11111111-1111-4111-8111-111111111111', '{"date": "2026-12-14", "entries": {}}');
-- Autosave writes again and again: the same row is updated, as the app's upsert does.
insert into public.count_drafts (user_id, venue_id, draft)
  values ('00000000-0000-0000-0000-000000000003', '11111111-1111-4111-8111-111111111111', '{"date": "2026-12-14", "entries": {"x": {"full": "2"}}}')
  on conflict (user_id, venue_id) do update set draft = excluded.draft, updated_at = now();
insert into public.results (name, ok) values
  ('staff keeps a count in progress', (select draft->'entries'->'x'->>'full' = '2' from public.count_drafts where venue_id = '11111111-1111-4111-8111-111111111111')),
  ('staff cannot keep one as someone else', public.refused($$insert into public.count_drafts (user_id, venue_id, draft) values ('00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', '{"date": "2026-12-14", "entries": {}}')$$)),
  ('a draft must be an object', public.refused($$update public.count_drafts set draft = '[]' where user_id = '00000000-0000-0000-0000-000000000003'$$));
select public.as_user(1);
insert into public.results (name, ok) values
  ('owner does not see staff''s count in progress', (select count(*) from public.count_drafts) = 0);
select public.as_user(4);
insert into public.results (name, ok) values
  ('outsider cannot keep a count in Main Bar', public.refused($$insert into public.count_drafts (venue_id, draft) values ('11111111-1111-4111-8111-111111111111', '{"date": "2026-12-14", "entries": {}}')$$));
select public.as_user(3);
delete from public.count_drafts where venue_id = '11111111-1111-4111-8111-111111111111';
insert into public.results (name, ok) values ('saved or discarded, it is gone', (select count(*) from public.count_drafts) = 0);
reset role;

-- 6c. Invoices & sales (023_upload_history.sql): the whole team sees the venue's invoices and sales
-- reports; anyone who may count files one as themselves; a manager or its sender removes it.
set role authenticated;
select public.as_user(3);
insert into public.upload_history (venue_id, kind, doc_date, date_from, total, quantity, lines)
  values ('11111111-1111-4111-8111-111111111111', 'sales', '2026-11-30', '2026-11-15', 840, 70, '[{"name": "Old Fashioned", "quantity": 60, "price": 14, "amount": 840}]');
insert into public.results (name, ok) values
  ('staff files a sales report as themselves', (select user_id = '00000000-0000-0000-0000-000000000003' from public.upload_history where kind = 'sales')),
  ('staff cannot file one as someone else', public.refused($$insert into public.upload_history (user_id, venue_id, kind, doc_date) values ('00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 'invoice', '2026-11-30')$$)),
  ('only invoice or sales', public.refused($$insert into public.upload_history (venue_id, kind, doc_date) values ('11111111-1111-4111-8111-111111111111', 'receipt', '2026-11-30')$$)),
  ('a report cannot start after it ends', public.refused($$insert into public.upload_history (venue_id, kind, doc_date, date_from) values ('11111111-1111-4111-8111-111111111111', 'sales', '2026-11-01', '2026-11-30')$$)),
  ('lines must be a list', public.refused($$insert into public.upload_history (venue_id, kind, doc_date, lines) values ('11111111-1111-4111-8111-111111111111', 'invoice', '2026-11-30', '{}')$$)),
  ('nobody edits a filed one', public.refused($$update public.upload_history set total = 1$$));
select public.as_user(2);
insert into public.upload_history (venue_id, kind, doc_date, vendor, total, quantity, lines)
  values ('11111111-1111-4111-8111-111111111111', 'invoice', '2026-11-28', 'Southern Glazer''s', 333, 12, '[{"name": "Buffalo Trace", "quantity": 12, "price": 27.75, "amount": 333}]');
select public.as_user(1);
insert into public.results (name, ok) values
  ('owner sees the team''s invoices and sales reports', (select count(*) from public.upload_history) = 2);
select public.as_user(4);
insert into public.results (name, ok) values
  ('outsider sees none', (select count(*) from public.upload_history) = 0),
  ('outsider cannot file into Main Bar', public.refused($$insert into public.upload_history (venue_id, kind, doc_date) values ('11111111-1111-4111-8111-111111111111', 'invoice', '2026-11-30')$$));
delete from public.upload_history;
select public.as_user(3);
insert into public.results (name, ok) values ('outsider removed nothing', (select count(*) from public.upload_history) = 2);
-- Staff can't remove the manager's invoice (it stays), only their own report.
delete from public.upload_history where kind = 'invoice';
insert into public.results (name, ok) values ('staff cannot remove a teammate''s invoice', (select count(*) from public.upload_history where kind = 'invoice') = 1);
delete from public.upload_history where kind = 'sales';
insert into public.results (name, ok) values ('staff removes their own report', (select count(*) from public.upload_history where kind = 'sales') = 0);
select public.as_user(2);
delete from public.upload_history;
insert into public.results (name, ok) values ('a manager removes any', (select count(*) from public.upload_history) = 0);
-- Once counting is Pro, a free venue files nothing (the app skips it; the database refuses it too).
reset role;
update public.app_settings set inventory_requires_pro = true;
set role authenticated;
select public.as_user(3);
insert into public.results (name, ok) values
  ('free venue with Pro on: nothing filed', public.refused($$insert into public.upload_history (venue_id, kind, doc_date) values ('11111111-1111-4111-8111-111111111111', 'invoice', '2026-11-30')$$));
reset role;
update public.app_settings set inventory_requires_pro = false;

-- 6d. Earlier invoices and sales (024_upload_history_backfill.sql): read from deliveries and counts,
-- once each, and never past the first one the app filed itself.
reset role;
update public.price_items set menu_price = 9, cost = 27.75 where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.cocktails set sell_price = 14 where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
insert into public.deliveries (user_id, venue_id, price_item_id, units, vendor, created_at, received_at) values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 6, 'RNDC', '2026-12-01 15:00:00+00', '2026-12-01 15:00:00+00'),
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 2, 'Breakthru', '2026-12-05 03:00:00+00', '2026-12-05 03:00:00+00');
update public.inventory_counts set counted_at = '2026-11-15 17:00:00+00', sales = '[]' where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
insert into public.inventory_counts (id, user_id, venue_id, counted_at, lines, sales) values
  ('abababab-abab-4bab-8bab-abababababab', '00000000-0000-0000-0000-000000000003', '11111111-1111-4111-8111-111111111111', '2026-11-30 17:00:00+00', '[]',
   '[{"key": "item:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "name": "Buffalo Trace", "sold": 20}, {"key": "cocktail:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "name": "Old Fashioned", "sold": 10}, {"key": "item:gone", "name": "Gone", "sold": 3}, {"key": "item:x", "name": "Zero", "sold": 0}]');
\ir ../024_upload_history_backfill.sql
\ir ../024_upload_history_backfill.sql
insert into public.results (name, ok) values
  ('earlier invoices: one per delivery batch, each once', (select count(*) from public.upload_history where kind = 'invoice') = 2),
  ('an earlier invoice: vendor, day (Eastern), lines priced at cost now', (select vendor = 'RNDC' and doc_date = '2026-12-01' and total = 166.5 and quantity = 6 and lines->0->>'name' = 'Buffalo Trace' from public.upload_history where kind = 'invoice' and vendor = 'RNDC')),
  ('late-night delivery files under the Eastern day', (select doc_date = '2026-12-04' from public.upload_history where vendor = 'Breakthru')),
  ('earlier sales: the count with drinks sold, once, over its period', (select count(*) = 1 and min(date_from) = '2026-11-15' and min(doc_date) = '2026-11-30' from public.upload_history where kind = 'sales')),
  ('earlier sales priced at menu prices; no price, no $; zero sold left out', (select total = 320 and quantity = 33 and jsonb_array_length(lines) = 3 and lines->2->>'amount' is null from public.upload_history where kind = 'sales')),
  ('filed under whoever saved them', (select user_id = '00000000-0000-0000-0000-000000000003' from public.upload_history where kind = 'sales'));
-- Once the app files invoices itself, a later run adds no earlier ones after that.
insert into public.upload_history (venue_id, user_id, kind, doc_date, created_at) values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000001', 'invoice', '2026-12-10', '2026-12-10 12:00:00+00');
insert into public.deliveries (user_id, venue_id, price_item_id, units, vendor, created_at, received_at) values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 'Same invoice as the app filed', '2026-12-10 12:00:00+00', '2026-12-10 12:00:00+00');
\ir ../024_upload_history_backfill.sql
insert into public.results (name, ok) values
  ('no earlier invoice filed past the app''s first', (select count(*) from public.upload_history where kind = 'invoice') = 3);
set role authenticated;
select public.as_user(3);
insert into public.results (name, ok) values ('the team sees the earlier ones', (select count(*) from public.upload_history) = 4);
reset role;
-- 025: the date printed on an invoice, kept apart from the day it's filed under. Invoices the app
-- filed before the column: dated before their upload day means the date was printed on them.
insert into public.upload_history (venue_id, user_id, kind, doc_date, vendor, created_at) values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000001', 'invoice', '2026-11-28', 'Dated', '2026-12-14 19:00:00+00'),
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000001', 'invoice', '2026-12-14', 'No date read', '2026-12-14 19:00:00+00');
\ir ../025_invoice_date.sql
\ir ../025_invoice_date.sql
insert into public.results (name, ok) values
  ('a dated invoice keeps its printed date', (select invoice_date = '2026-11-28' from public.upload_history where vendor = 'Dated')),
  ('one filed under its upload day has no printed date', (select invoice_date is null from public.upload_history where vendor = 'No date read')),
  ('earlier ones read from deliveries have no printed date', (select bool_and(invoice_date is null) from public.upload_history where source_key like 'deliveries:%'));
set role authenticated;
select public.as_user(1);
insert into public.upload_history (venue_id, kind, doc_date, invoice_date, vendor) values ('11111111-1111-4111-8111-111111111111', 'invoice', '2026-12-01', '2026-12-01', 'From the app');
insert into public.results (name, ok) values ('the app files the printed date', (select invoice_date = '2026-12-01' from public.upload_history where vendor = 'From the app'));
reset role;
-- 026: fixing the date on a filed invoice. It's refiled under the new date; cleared, under its upload day.
\ir ../026_edit_invoice_date.sql
\ir ../026_edit_invoice_date.sql
set role authenticated;
select public.as_user(1);
update public.upload_history set invoice_date = '2026-11-20' where vendor = 'No date read';
insert into public.results (name, ok) values
  ('owner fixes an invoice date, and it''s refiled under it', (select invoice_date = '2026-11-20' and doc_date = '2026-11-20' from public.upload_history where vendor = 'No date read'));
update public.upload_history set invoice_date = null where vendor = 'No date read';
insert into public.results (name, ok) values
  ('cleared: filed under its upload day (Eastern)', (select invoice_date is null and doc_date = '2026-12-14' from public.upload_history where vendor = 'No date read')),
  ('a date in the future is refused', public.refused($$update public.upload_history set invoice_date = current_date + 30 where vendor = 'Dated'$$)),
  ('only the date can change', public.refused($$update public.upload_history set total = 1 where vendor = 'Dated'$$)),
  ('the filing day can''t be set on its own', public.refused($$update public.upload_history set doc_date = '2026-01-01' where vendor = 'Dated'$$));
update public.upload_history set invoice_date = '2026-12-10' where source_key like 'deliveries:%' and vendor = 'RNDC';
insert into public.results (name, ok) values
  ('an earlier invoice (from deliveries) can be given its date', (select invoice_date = '2026-12-10' and doc_date = '2026-12-10' from public.upload_history where source_key like 'deliveries:%' and vendor = 'RNDC'));
select public.as_user(3);
update public.upload_history set invoice_date = '2026-11-01' where vendor = 'Dated';
insert into public.results (name, ok) values ('staff can''t change a teammate''s invoice', (select invoice_date = '2026-11-28' from public.upload_history where vendor = 'Dated'));
insert into public.upload_history (venue_id, kind, doc_date, vendor) values ('11111111-1111-4111-8111-111111111111', 'invoice', '2026-12-14', 'Staff upload');
update public.upload_history set invoice_date = '2026-12-12' where vendor = 'Staff upload';
insert into public.results (name, ok) values ('staff fixes the date on their own upload', (select invoice_date = '2026-12-12' and doc_date = '2026-12-12' from public.upload_history where vendor = 'Staff upload'));
select public.as_user(4);
update public.upload_history set invoice_date = '2026-11-01';
reset role;
insert into public.results (name, ok) values
  ('an outsider changes nothing', (select invoice_date = '2026-11-28' from public.upload_history where vendor = 'Dated')),
  ('sales reports have no invoice date to change', (select bool_and(invoice_date is null) from public.upload_history where kind = 'sales'));

-- 028: an invoice's deliveries count on its date. The ones read back are tied to their invoice; one
-- already given a date (RNDC, Dec 10) moves there; fixing or clearing a date moves them again.
\ir ../028_dated_deliveries.sql
\ir ../028_dated_deliveries.sql
insert into public.results (name, ok) values
  ('earlier deliveries are tied to their invoice', (select bool_and(d.upload_id = u.id) from public.deliveries d join public.upload_history u on u.source_key = 'deliveries:' || d.venue_id || ':' || extract(epoch from d.created_at)::text)),
  ('an invoice already dated moves its deliveries to that date (midday Eastern)', (select received_at = '2026-12-10 17:00:00+00' from public.deliveries where vendor = 'RNDC')),
  ('undated ones stay put', (select received_at = '2026-12-05 03:00:00+00' from public.deliveries where vendor = 'Breakthru'));
set role authenticated;
select public.as_user(1);
update public.upload_history set invoice_date = '2026-11-29' where source_key like 'deliveries:%' and vendor = 'RNDC';
insert into public.results (name, ok) values
  ('fixing the date moves what it brought in', (select received_at = '2026-11-29 17:00:00+00' from public.deliveries where vendor = 'RNDC'));
update public.upload_history set invoice_date = null where source_key like 'deliveries:%' and vendor = 'RNDC';
insert into public.results (name, ok) values
  ('cleared: back to when it was saved', (select received_at = '2026-12-01 15:00:00+00' from public.deliveries where vendor = 'RNDC'));
-- The app's own: deliveries tagged with the invoice's id before it's filed.
insert into public.deliveries (venue_id, price_item_id, units, vendor, received_at, upload_id)
  values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 3, 'Tagged', '2026-12-08 17:00:00+00', '12121212-1212-4212-8212-121212121212');
insert into public.upload_history (id, venue_id, kind, doc_date, invoice_date, vendor)
  values ('12121212-1212-4212-8212-121212121212', '11111111-1111-4111-8111-111111111111', 'invoice', '2026-12-08', '2026-12-08', 'Tagged');
update public.upload_history set invoice_date = '2026-12-02' where id = '12121212-1212-4212-8212-121212121212';
insert into public.results (name, ok) values
  ('an app invoice''s date fixed: its deliveries follow', (select received_at = '2026-12-02 17:00:00+00' from public.deliveries where vendor = 'Tagged'));
reset role;
-- A delivery tagged with another venue's invoice id is never moved by it.
insert into public.price_items (id, user_id, venue_id, name, category, size_ml, cost)
  select 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0', '00000000-0000-0000-0000-000000000004', id, 'Other bar bottle', 'spirit', 750, 10
  from public.venues where user_id = '00000000-0000-0000-0000-000000000004' limit 1
on conflict (id) do nothing;
insert into public.deliveries (user_id, venue_id, price_item_id, units, vendor, received_at, upload_id)
  select '00000000-0000-0000-0000-000000000004', venue_id, 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0', 1, 'Other venue', '2026-12-08 17:00:00+00', '12121212-1212-4212-8212-121212121212'
  from public.price_items where id = 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0';
set role authenticated;
select public.as_user(1);
update public.upload_history set invoice_date = '2026-12-03' where id = '12121212-1212-4212-8212-121212121212';
reset role;
insert into public.results (name, ok) values
  ('another venue''s delivery with the same tag stays put', (select received_at = '2026-12-08 17:00:00+00' from public.deliveries where vendor = 'Other venue')),
  ('the function can''t be called directly', not has_function_privilege('authenticated', 'public.upload_history_move_deliveries()', 'execute'));

delete from public.upload_history;
delete from public.deliveries;
update public.inventory_counts set sales = '[]';

-- 6e. The Waste log (027_waste_log.sql): the team sees it; anyone who counts logs waste as
-- themselves, for a bottle of this venue; a manager or whoever logged it removes it.
reset role;
-- A bottle from another venue (the outsider's), to try logging against Main Bar.
insert into public.price_items (id, user_id, venue_id, name, category, size_ml, cost)
  select 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0', '00000000-0000-0000-0000-000000000004', id, 'Other bar bottle', 'spirit', 750, 10
  from public.venues where user_id = '00000000-0000-0000-0000-000000000004' limit 1
on conflict (id) do nothing;
\ir ../027_waste_log.sql
\ir ../027_waste_log.sql
set role authenticated;
select public.as_user(3);
insert into public.waste_log (venue_id, price_item_id, amount, unit_cost, reason, note)
  values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 0.5, 27.75, 'spill', 'dropped at close');
insert into public.results (name, ok) values
  ('staff logs waste as themselves', (select user_id = '00000000-0000-0000-0000-000000000003' from public.waste_log where reason = 'spill')),
  ('not as someone else', public.refused($$insert into public.waste_log (user_id, venue_id, price_item_id, amount, reason) values ('00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 'spill')$$)),
  ('a reason from the list', public.refused($$insert into public.waste_log (venue_id, price_item_id, amount, reason) values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 'drank it')$$)),
  ('more than nothing', public.refused($$insert into public.waste_log (venue_id, price_item_id, amount, reason) values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 0, 'spill')$$)),
  ('not logged ahead', public.refused($$insert into public.waste_log (venue_id, price_item_id, amount, reason, logged_at) values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 'spill', now() + interval '10 days')$$)),
  ('only this venue''s bottles', public.refused($$insert into public.waste_log (venue_id, price_item_id, amount, reason) values ('11111111-1111-4111-8111-111111111111', 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0', 1, 'spill')$$)),
  ('an entry can''t be edited', public.refused($$update public.waste_log set amount = 9$$));
select public.as_user(2);
insert into public.waste_log (venue_id, price_item_id, amount, unit_cost, reason, note, logged_at)
  values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 27.75, 'kitchen', 'bourbon glaze', now() - interval '3 days');
select public.as_user(1);
insert into public.results (name, ok) values ('owner sees the team''s waste', (select count(*) from public.waste_log) = 2);
select public.as_user(4);
insert into public.results (name, ok) values
  ('outsider sees none', (select count(*) from public.waste_log) = 0),
  ('outsider can''t log into Main Bar', public.refused($$insert into public.waste_log (venue_id, price_item_id, amount, reason) values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 'spill')$$));
select public.as_user(3);
delete from public.waste_log where reason = 'kitchen';
insert into public.results (name, ok) values ('staff can''t remove a teammate''s entry', (select count(*) from public.waste_log where reason = 'kitchen') = 1);
delete from public.waste_log where reason = 'spill';
insert into public.results (name, ok) values ('staff removes their own', (select count(*) from public.waste_log where reason = 'spill') = 0);
select public.as_user(2);
delete from public.waste_log;
insert into public.results (name, ok) values ('a manager removes any', (select count(*) from public.waste_log) = 0);
reset role;
update public.app_settings set inventory_requires_pro = true;
set role authenticated;
select public.as_user(3);
insert into public.results (name, ok) values
  ('free venue with Pro on: no waste logged', public.refused($$insert into public.waste_log (venue_id, price_item_id, amount, reason) values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 1, 'spill')$$));
reset role;
update public.app_settings set inventory_requires_pro = false;

-- 6f. Batches on a count (029_count_batches.sql): kept with the count, a list, never anything else.
\ir ../029_count_batches.sql
\ir ../029_count_batches.sql
insert into public.results (name, ok) values
  ('old counts have no batches', (select batches = '[]'::jsonb from public.inventory_counts where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'));
set role authenticated;
select public.as_user(3);
update public.inventory_counts set batches = '[{"key":"recipe:x","name":"Simple syrup","yieldMl":1000,"cost":2,"full":1,"partial":0.5,"parts":[]}]'
  where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
insert into public.results (name, ok) values
  ('staff counts batches on their count', (select jsonb_array_length(batches) = 1 from public.inventory_counts where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')),
  ('batches are a list', public.refused($$update public.inventory_counts set batches = '{"key":"x"}' where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'$$));
set role authenticated;
select public.as_user(4);
insert into public.results (name, ok) values
  ('an outsider sees no batches', (select count(*) from public.inventory_counts where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') = 0);
reset role;

-- 6g. Menu lists (030_menu_lists.sql): a manager moves a cocktail and marks a bottle N/A; Staff can't.
\ir ../030_menu_lists.sql
\ir ../030_menu_lists.sql
insert into public.results (name, ok) values
  ('cocktails start on no list (signature)', (select menu_section is null from public.cocktails where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')),
  ('bottles start alcoholic', (select bool_and(not non_alcoholic) from public.price_items));
set role authenticated;
select public.as_user(2);
update public.cocktails set menu_section = 'classic' where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
update public.price_items set non_alcoholic = true where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
insert into public.results (name, ok) values
  ('manager moves a cocktail to the full menu', (select menu_section = 'classic' from public.cocktails where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')),
  ('manager marks a bottle N/A', (select non_alcoholic from public.price_items where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')),
  ('only the three menus', public.refused($$update public.cocktails set menu_section = 'dessert' where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'$$));
select public.as_user(3);
update public.cocktails set menu_section = 'na' where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
update public.price_items set non_alcoholic = false where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
reset role;
insert into public.results (name, ok) values
  ('staff cannot move a cocktail', (select menu_section = 'classic' from public.cocktails where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')),
  ('staff cannot unmark a bottle', (select non_alcoholic from public.price_items where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
update public.price_items set non_alcoholic = false where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

-- 7. Pro belongs to the venue. With counting locked to Pro, a paid Main Bar lets its Staff count;
-- the staff member's own venue stays free.
reset role;
update public.app_settings set inventory_requires_pro = true;
insert into public.subscriptions (user_id, venue_id, stripe_customer_id, stripe_subscription_id, status)
  values ('00000000-0000-0000-0000-000000000001', '11111111-1111-4111-8111-111111111111', 'cus_1', 'sub_1', 'active');
set role authenticated;
select public.as_user(3);
insert into public.results (name, ok) values
  ('staff counts on a Pro venue', public.inventory_allowed('11111111-1111-4111-8111-111111111111')),
  ('staff own venue still free', not public.inventory_allowed(public.first_venue_of('00000000-0000-0000-0000-000000000003'))),
  ('staff sees plan pro', public.venue_plan('11111111-1111-4111-8111-111111111111') = 'pro'),
  ('staff own venue plan free', public.venue_plan(public.first_venue_of('00000000-0000-0000-0000-000000000003')) = 'free'),
  ('staff cannot read the subscription itself', (select count(*) from public.subscriptions) = 0);
select public.as_user(4);
insert into public.results (name, ok) values ('outsider gets no plan', public.venue_plan('11111111-1111-4111-8111-111111111111') is null);
-- A Searwise-only plan on the venue doesn't make it Shakewise Pro for the team; the bundle does.
reset role; update public.subscriptions set product = 'searwise';
set role authenticated;
select public.as_user(3);
insert into public.results (name, ok) values
  ('searwise-only plan: staff cannot count', not public.inventory_allowed('11111111-1111-4111-8111-111111111111')),
  ('searwise-only plan: plan free', public.venue_plan('11111111-1111-4111-8111-111111111111') = 'free');
reset role; update public.subscriptions set product = 'bundle';
set role authenticated;
select public.as_user(3);
insert into public.results (name, ok) values ('bundle plan: staff can count', public.inventory_allowed('11111111-1111-4111-8111-111111111111'));
reset role;
update public.app_settings set inventory_requires_pro = false;
delete from public.subscriptions;
-- A Pro code on the owner's account covers the venue for the team too.
insert into public.pro_codes (code, days, redeemed_by, redeemed_at, pro_until)
  values ('SW-TEST-CODE', 30, '00000000-0000-0000-0000-000000000001', now(), now() + interval '30 days');
set role authenticated;
select public.as_user(2);
insert into public.results (name, ok) values ('owner code makes venue pro for manager', public.venue_plan('11111111-1111-4111-8111-111111111111') = 'pro');
reset role;
delete from public.pro_codes;
set role authenticated;

-- 8. Expired and deleted links stop working.
reset role;
update public.venue_invites set expires_at = now() - interval '1 minute' where token = 'frommanager';
set role authenticated;
select public.as_user(4);
insert into public.results (name, ok) values
  ('expired link refused', public.refused($$select * from public.accept_venue_invite('frommanager')$$)),
  ('preview says expired', (select expired from public.invite_preview('frommanager')));
select public.as_user(1);
delete from public.venue_invites where token = 'managerlink';
select public.as_user(4);
insert into public.results (name, ok) values ('deleted link refused', public.refused($$select * from public.accept_venue_invite('managerlink')$$));

-- 9. A Staff member opening a Manager link is promoted; a manager opening a Staff link stays manager.
select public.as_user(1);
insert into public.venue_invites (token, venue_id, role) values ('newmanager', '11111111-1111-4111-8111-111111111111', 'manager');
select public.as_user(3);
insert into public.results (name, ok) values ('staff to manager by link', (select role = 'manager' from public.accept_venue_invite('newmanager')));
select public.as_user(2);
insert into public.results (name, ok) values ('manager stays manager on staff link', (select role = 'manager' from public.accept_venue_invite('stafflink')));

-- 10. The owner changes roles and removes people; anyone can leave; a manager removes Staff only.
select public.as_user(1);
update public.venue_members set role = 'staff' where user_id = '00000000-0000-0000-0000-000000000003';
reset role;
insert into public.results (name, ok) select 'owner set them back to staff', role = 'staff' from public.venue_members where user_id = '00000000-0000-0000-0000-000000000003';
set role authenticated;
select public.as_user(2);
delete from public.venue_members where user_id = '00000000-0000-0000-0000-000000000003';
reset role;
insert into public.results (name, ok) values
  ('manager removed staff', (select count(*) from public.venue_members where user_id = '00000000-0000-0000-0000-000000000003') = 0);
set role authenticated;
select public.as_user(2);
delete from public.venue_members where user_id = '00000000-0000-0000-0000-000000000002';
insert into public.results (name, ok) values
  ('manager left', (select count(*) from public.venue_members) = 0),
  ('after leaving, sees nothing', (select count(*) from public.price_items where venue_id = '11111111-1111-4111-8111-111111111111') = 0);

-- 11. Deleting the venue removes its team and links.
select public.as_user(1);
delete from public.venues where id = '11111111-1111-4111-8111-111111111111';
reset role;
insert into public.results (name, ok) values
  ('venue gone', (select count(*) from public.venues where id = '11111111-1111-4111-8111-111111111111') = 0),
  ('links gone', (select count(*) from public.venue_invites) = 0);

-- 12. The server (secret key) can read what it needs to work out a request's venue, bottles and team.
insert into public.results (name, ok) values
  ('server reads venues, bottles, members', has_table_privilege('service_role', 'public.venues', 'select')
     and has_table_privilege('service_role', 'public.price_items', 'select')
     and has_table_privilege('service_role', 'public.venue_members', 'select'));

\pset footer off
select n, name, ok from public.results order by n;
select count(*) filter (where not ok or ok is null) as failures, count(*) as checks from public.results;
