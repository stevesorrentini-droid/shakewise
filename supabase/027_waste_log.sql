-- Shakewise: the Waste log. Bottles that leave the bar without being sold: given to the kitchen,
-- spilled, broken, spoiled, comped. Logged waste is taken out of a count's unaccounted gap.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run, after 026. Run it BEFORE pushing the code.
-- Safe to run again.
--
-- amount is in buy units, like counts and deliveries: bottles, kegs or cases (a can from a case is a
-- fraction of the case). unit_cost is the bottle's cost when it was logged, so a later price change
-- doesn't rewrite what the waste cost. logged_at is when it happened (it can be backdated).
-- Everyone on the venue's team sees the log; anyone who may count adds to it (Pro once billing is on);
-- a manager, or whoever logged it, removes an entry.

create table if not exists public.waste_log (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  price_item_id uuid not null references public.price_items (id) on delete cascade,
  amount numeric not null check (amount > 0 and amount <= 10000),
  unit_cost numeric not null default 0 check (unit_cost between 0 and 1000000),
  reason text not null check (reason in ('kitchen', 'spill', 'broken', 'spoiled', 'comp', 'other')),
  note text not null default '' check (char_length(note) <= 200),
  logged_at timestamptz not null default now() check (logged_at > '2000-01-01'),
  created_at timestamptz not null default now()
);

create index if not exists waste_log_venue_logged_idx on public.waste_log (venue_id, logged_at desc);

alter table public.waste_log enable row level security;
grant select, insert, delete on table public.waste_log to authenticated;

drop policy if exists "Read venue waste" on public.waste_log;
create policy "Read venue waste" on public.waste_log
  for select to authenticated using (public.can_view_venue(venue_id));

drop policy if exists "Log waste" on public.waste_log;
create policy "Log waste" on public.waste_log
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.can_view_venue(venue_id)
    and public.inventory_allowed(venue_id)
    and logged_at <= now() + interval '1 day'
    and exists (select 1 from public.price_items p where p.id = price_item_id and p.venue_id = waste_log.venue_id)
  );

drop policy if exists "Remove waste" on public.waste_log;
create policy "Remove waste" on public.waste_log
  for delete to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)));

notify pgrst, 'reload schema';
