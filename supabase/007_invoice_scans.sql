-- Shakewise: one row per invoice read by AI. Used to cap scans per account per day
-- (each read costs a few cents) and to see how much the feature is used.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

create table if not exists public.invoice_scans (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  media_type text not null,
  bytes integer not null,
  line_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists invoice_scans_user_day_idx on public.invoice_scans (user_id, created_at desc);

-- Only the server (secret key = service_role) writes; people can see their own scans.
grant select on table public.invoice_scans to authenticated;
grant select, insert on table public.invoice_scans to service_role;

alter table public.invoice_scans enable row level security;

drop policy if exists "Read own invoice scans" on public.invoice_scans;
create policy "Read own invoice scans" on public.invoice_scans
  for select to authenticated
  using ((select auth.uid()) = user_id);
