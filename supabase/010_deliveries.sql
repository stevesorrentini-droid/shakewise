-- Shakewise: deliveries from scanned invoices, so the next inventory count's "Received" fills itself.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

-- One row per bottle per invoice. Units are buy units: bottles, kegs, or cases (like inventory counts).
create table if not exists public.deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Removing a bottle from the price list removes its deliveries too.
  price_item_id uuid not null references public.price_items (id) on delete cascade,
  units numeric not null check (units > 0 and units <= 100000),
  vendor text not null default '' check (char_length(vendor) <= 120),
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists deliveries_user_received_idx on public.deliveries (user_id, received_at desc);

grant select, insert, delete on table public.deliveries to authenticated;
alter table public.deliveries enable row level security;

drop policy if exists "Read own deliveries" on public.deliveries;
create policy "Read own deliveries" on public.deliveries
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Inventory is Pro once billing is on, so logging deliveries for it is too (same switch as counts).
-- The bottle must be on your own price list.
drop policy if exists "Add own deliveries" on public.deliveries;
create policy "Add own deliveries" on public.deliveries
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and (select public.inventory_allowed())
    and exists (select 1 from public.price_items p where p.id = price_item_id and p.user_id = (select auth.uid()))
  );

drop policy if exists "Delete own deliveries" on public.deliveries;
create policy "Delete own deliveries" on public.deliveries
  for delete to authenticated
  using ((select auth.uid()) = user_id);
