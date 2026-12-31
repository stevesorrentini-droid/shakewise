-- Connect Toast: one venue's read-only Toast API credentials (Toast "standard API access"), so
-- Shakewise can pull item sales for a count period instead of an uploaded report.
--
-- The client secret is kept in Supabase Vault (encrypted at rest), never in this table, and only
-- the server (service role) can read it, through toast_credentials. The venue's team can see that
-- a connection exists, its location and when it last pulled; owners and Managers connect and
-- disconnect through the server, which checks their role first.
-- Safe to run twice.

create table if not exists public.toast_connections (
  venue_id uuid primary key references public.venues (id) on delete cascade,
  api_host text not null check (api_host ~ '^https://[a-z0-9-]+(\.[a-z0-9-]+)*\.toasttab\.com$'),
  client_id text not null check (char_length(client_id) between 1 and 200),
  restaurant_guid uuid not null,
  restaurant_name text not null default '' check (char_length(restaurant_name) <= 200),
  -- vault.secrets.id of the client secret.
  secret_id uuid not null,
  connected_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_pull_at timestamptz,
  last_error text not null default '' check (char_length(last_error) <= 500)
);

alter table public.toast_connections enable row level security;
grant select on table public.toast_connections to authenticated;
revoke insert, update, delete on table public.toast_connections from authenticated, anon;
-- The server records each pull and removes a connection; it saves one only through toast_connect.
grant select, update, delete on table public.toast_connections to service_role;

drop policy if exists "Read Toast connection" on public.toast_connections;
create policy "Read Toast connection" on public.toast_connections
  for select to authenticated using (public.can_view_venue(venue_id));

-- A removed connection (or a deleted venue) takes its secret with it.
create or replace function public.toast_connections_drop_secret() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;

drop trigger if exists toast_connections_drop_secret on public.toast_connections;
create trigger toast_connections_drop_secret after delete on public.toast_connections
  for each row execute function public.toast_connections_drop_secret();

-- Save (or replace) a venue's connection and its secret in one step. Server only.
create or replace function public.toast_connect(
  p_venue uuid, p_host text, p_client_id text, p_guid uuid, p_name text, p_secret text, p_user uuid
) returns void
  language plpgsql security definer set search_path = '' as $$
declare
  sid uuid;
begin
  select secret_id into sid from public.toast_connections where venue_id = p_venue;
  if sid is not null then
    perform vault.update_secret(sid, p_secret);
  else
    sid := vault.create_secret(p_secret, 'toast:' || p_venue::text || ':' || gen_random_uuid()::text, 'Toast API client secret');
  end if;
  insert into public.toast_connections (venue_id, api_host, client_id, restaurant_guid, restaurant_name, secret_id, connected_by, created_at, last_pull_at, last_error)
  values (p_venue, p_host, p_client_id, p_guid, coalesce(p_name, ''), sid, p_user, now(), null, '')
  on conflict (venue_id) do update set
    api_host = excluded.api_host, client_id = excluded.client_id, restaurant_guid = excluded.restaurant_guid,
    restaurant_name = excluded.restaurant_name, secret_id = excluded.secret_id, connected_by = excluded.connected_by,
    created_at = now(), last_pull_at = null, last_error = '';
end $$;

-- What the server needs to call Toast for a venue, secret included. Server only.
create or replace function public.toast_credentials(p_venue uuid)
  returns table (api_host text, client_id text, restaurant_guid uuid, client_secret text)
  language sql security definer set search_path = '' as $$
  select t.api_host, t.client_id, t.restaurant_guid, s.decrypted_secret
  from public.toast_connections t
  join vault.decrypted_secrets s on s.id = t.secret_id
  where t.venue_id = p_venue;
$$;

revoke all on function public.toast_connect(uuid, text, text, uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.toast_credentials(uuid) from public, anon, authenticated;
revoke all on function public.toast_connections_drop_secret() from public, anon, authenticated;
grant execute on function public.toast_connect(uuid, text, text, uuid, text, text, uuid) to service_role;
grant execute on function public.toast_credentials(uuid) to service_role;

notify pgrst, 'reload schema';
