-- A past month's totals, from a bar's own sheet: what a month cost and sold before Shakewise was
-- counting it (or alongside it). Opening stock + purchases − closing stock − what left without being
-- sold (transfers, comps) is the beverage cost; over sales, the beverage cost %. Inventory shows it as
-- that month's summary, marked as from the sheet, and the cost % chart includes it.
-- One row per venue and month. The venue's team reads it; whoever can edit the venue writes it.
-- Safe to run twice.

create table if not exists public.month_totals (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  opening_stock numeric(12, 2) not null default 0 check (opening_stock >= 0),
  purchases numeric(12, 2) not null default 0 check (purchases >= 0),
  closing_stock numeric(12, 2) not null default 0 check (closing_stock >= 0),
  -- Bottles that left without being sold: transfers to another outlet, comps, spills.
  other_out numeric(12, 2) not null default 0 check (other_out >= 0),
  other_out_note text not null default '' check (char_length(other_out_note) <= 300),
  sales_spirit numeric(12, 2) not null default 0 check (sales_spirit >= 0),
  sales_wine numeric(12, 2) not null default 0 check (sales_wine >= 0),
  sales_beer numeric(12, 2) not null default 0 check (sales_beer >= 0),
  sales_other numeric(12, 2) not null default 0 check (sales_other >= 0),
  -- The file it came from, or empty when typed in.
  source text not null default '' check (char_length(source) <= 200),
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, month)
);

alter table public.month_totals enable row level security;
grant select, insert, update, delete on table public.month_totals to authenticated;

drop policy if exists "Read month totals" on public.month_totals;
create policy "Read month totals" on public.month_totals
  for select to authenticated using (public.can_view_venue(venue_id));

drop policy if exists "Add month totals" on public.month_totals;
create policy "Add month totals" on public.month_totals
  for insert to authenticated with check (public.can_edit_venue(venue_id));

drop policy if exists "Change month totals" on public.month_totals;
create policy "Change month totals" on public.month_totals
  for update to authenticated using (public.can_edit_venue(venue_id)) with check (public.can_edit_venue(venue_id));

drop policy if exists "Remove month totals" on public.month_totals;
create policy "Remove month totals" on public.month_totals
  for delete to authenticated using (public.can_edit_venue(venue_id));

notify pgrst, 'reload schema';
