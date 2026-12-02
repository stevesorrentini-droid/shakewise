-- Shakewise: one row per Menu check-up report emailed. Used to cap reports per account per day
-- (each one is an email sent from shakewise.app, so it's limited to protect the domain).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

create table if not exists public.report_emails (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  line_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists report_emails_user_day_idx on public.report_emails (user_id, created_at desc);

-- Only the server (secret key = service_role) writes; people can see their own.
grant select on table public.report_emails to authenticated;
grant select, insert on table public.report_emails to service_role;

alter table public.report_emails enable row level security;

drop policy if exists "Read own report emails" on public.report_emails;
create policy "Read own report emails" on public.report_emails
  for select to authenticated
  using ((select auth.uid()) = user_id);
