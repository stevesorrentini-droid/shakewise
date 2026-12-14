-- Shakewise: the Invoices & sales tab. A record of every invoice saved and every sales report used.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.
-- Safe to run again.
--
-- Until now an invoice left only its prices (price_items) and what it brought in (deliveries), and a
-- sales report only its drinks sold on a count. Now each one also leaves a row here: who sent it in,
-- the date on it, the vendor, its lines and its $ total, so the venue can look back by week, month,
-- quarter or year. The file itself is not kept (it's deleted after it's read, as before).
-- Everyone on the venue's team sees them; anyone who may count adds them (Pro once billing is on);
-- a manager, or whoever sent one in, deletes it.

create table if not exists public.upload_history (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  -- Kept when a teammate deletes their account: the venue's history stays whole.
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  kind text not null check (kind in ('invoice', 'sales')),
  -- The invoice's date, or the last day a sales report covers (the day it's filed under).
  doc_date date not null,
  -- A sales report's first day (null for invoices, or a report with no dates on it).
  date_from date check (date_from is null or date_from <= doc_date),
  vendor text not null default '' check (char_length(vendor) <= 120),
  file_name text not null default '' check (char_length(file_name) <= 200),
  -- Invoice: what it cost (quantity x price per line). Sales report: what the drinks sold for.
  total numeric not null default 0 check (total between -10000000 and 10000000),
  -- Invoice: bottles, kegs or cases. Sales report: drinks sold.
  quantity numeric not null default 0 check (quantity between 0 and 10000000),
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array' and pg_column_size(lines) < 262144),
  created_at timestamptz not null default now()
);

create index if not exists upload_history_venue_date_idx on public.upload_history (venue_id, doc_date desc);

alter table public.upload_history enable row level security;
grant select, insert, delete on table public.upload_history to authenticated;

drop policy if exists "Read venue uploads" on public.upload_history;
create policy "Read venue uploads" on public.upload_history
  for select to authenticated using (public.can_view_venue(venue_id));

drop policy if exists "Add own uploads" on public.upload_history;
create policy "Add own uploads" on public.upload_history
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_view_venue(venue_id) and public.inventory_allowed(venue_id));

drop policy if exists "Delete venue uploads" on public.upload_history;
create policy "Delete venue uploads" on public.upload_history
  for delete to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)));

notify pgrst, 'reload schema';
