-- Shakewise: team access. A venue's owner (or a manager) shares an invite link; whoever opens it
-- and signs in joins that venue as a Manager or Staff.
--   Owner   (venues.user_id): everything, plus billing, roles and deleting the venue.
--   Manager: everything in the venue except billing, roles and deleting it. Can invite Staff.
--   Staff:   sees everything, counts inventory (and fixes their own counts). Can't change prices,
--            cocktails, batches or deliveries.
-- The rules below are what keeps this true; the app only hides what a role can't do.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code,
-- and after 017_products.sql and 018_server_venue_grants.sql.
-- Safe to run twice. Nothing changes for anyone until they share a link.

-- 1. Who else is in a venue. The owner isn't listed here: the owner is venues.user_id.
create table if not exists public.venue_members (
  venue_id uuid not null references public.venues (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('manager', 'staff')),
  -- Copied from the account when they join, so the team list can show who's who.
  email text not null default '' check (char_length(email) <= 320),
  joined_at timestamptz not null default now(),
  primary key (venue_id, user_id)
);
create index if not exists venue_members_user_idx on public.venue_members (user_id);

-- 2. Invite links. The token is the secret part of the link; a link works for 7 days, for anyone
-- who opens it (a bar texts one link to the whole team), until it's deleted.
create table if not exists public.venue_invites (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  venue_id uuid not null references public.venues (id) on delete cascade,
  role text not null check (role in ('manager', 'staff')),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index if not exists venue_invites_venue_idx on public.venue_invites (venue_id, created_at desc);

-- 3. Who am I in this venue? 'owner', 'manager', 'staff', or null. Security definer so the rules
-- below can ask without tripping over the members table's own rules.
create or replace function public.venue_role(v uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.venues where id = v and user_id = (select auth.uid())) then 'owner'
    else (select m.role from public.venue_members m where m.venue_id = v and m.user_id = (select auth.uid()))
  end;
$$;
revoke all on function public.venue_role(uuid) from public;
grant execute on function public.venue_role(uuid) to authenticated;

create or replace function public.can_view_venue(v uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.venue_role(v) is not null;
$$;
grant execute on function public.can_view_venue(uuid) to authenticated;

create or replace function public.can_edit_venue(v uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.venue_role(v) in ('owner', 'manager');
$$;
grant execute on function public.can_edit_venue(uuid) to authenticated;

-- my_venue (014) now means "a venue I can change": the owner's, or one I manage.
create or replace function public.my_venue(v uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.can_edit_venue(v);
$$;
grant execute on function public.my_venue(uuid) to authenticated;

-- 4. Pro belongs to the venue: its live subscription (whoever pays for it) or its owner's code.
-- A Searwise-only subscription doesn't count (017_products.sql); the both-apps bundle does.
create or replace function public.venue_is_pro(v uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1 from public.subscriptions sub
      where sub.venue_id = v and sub.status in ('active', 'trialing', 'past_due')
        and (sub.product is null or sub.product in ('shakewise', 'bundle'))
    )
    or exists (
      select 1 from public.pro_codes c join public.venues ven on ven.user_id = c.redeemed_by
      where ven.id = v and c.pro_until > now()
    );
$$;
revoke all on function public.venue_is_pro(uuid) from public;

-- Saving counts: allowed during the beta, on a Pro venue, or with your own unexpired code (as before).
create or replace function public.inventory_allowed(v uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce(
        (select s.inventory_requires_pro or (s.pro_required_from is not null and now() >= s.pro_required_from)
           from public.app_settings s where s.id),
        false)
      or public.venue_is_pro(v)
      or exists (
        select 1 from public.pro_codes c
        where c.redeemed_by = (select auth.uid())
          and c.pro_until > now()
      );
$$;
revoke all on function public.inventory_allowed(uuid) from public;
grant execute on function public.inventory_allowed(uuid) to authenticated;

-- The plan a teammate sees for a shared venue (they can't read the owner's subscriptions):
-- 'pro' or 'free'. Null if you're not in the venue.
create or replace function public.venue_plan(v uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.venue_role(v) is null then null
              when public.venue_is_pro(v) then 'pro'
              else 'free' end;
$$;
revoke all on function public.venue_plan(uuid) from public;
grant execute on function public.venue_plan(uuid) to authenticated;

-- 5. Venues: members can see them; the owner and managers can rename them; only the owner deletes.
drop policy if exists "Read own venues" on public.venues;
drop policy if exists "Read venues I'm in" on public.venues;
-- The owner check comes first so a brand-new venue can be read back as it's added (see 020).
create policy "Read venues I'm in" on public.venues
  for select to authenticated using ((select auth.uid()) = user_id or public.can_view_venue(id));
drop policy if exists "Edit own venues" on public.venues;
drop policy if exists "Edit venues I run" on public.venues;
create policy "Edit venues I run" on public.venues
  for update to authenticated using (public.can_edit_venue(id)) with check (public.can_edit_venue(id));
drop policy if exists "Delete own venues" on public.venues;
create policy "Delete own venues" on public.venues
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Nobody can hand a venue to someone else by editing its owner.
create or replace function public.keep_venue_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'A venue''s owner can''t be changed.';
  end if;
  return new;
end;
$$;
drop trigger if exists venues_keep_owner on public.venues;
create trigger venues_keep_owner
  before update on public.venues
  for each row execute function public.keep_venue_owner();

-- 6. Bottles and cocktails: everyone in the venue reads them; the owner and managers change them.
drop policy if exists "Read own price items" on public.price_items;
drop policy if exists "Read venue price items" on public.price_items;
create policy "Read venue price items" on public.price_items
  for select to authenticated using (public.can_view_venue(venue_id));
drop policy if exists "Add own price items" on public.price_items;
create policy "Add own price items" on public.price_items
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_edit_venue(venue_id));
drop policy if exists "Edit own price items" on public.price_items;
create policy "Edit own price items" on public.price_items
  for update to authenticated
  using (public.can_edit_venue(venue_id))
  with check (public.can_edit_venue(venue_id));
drop policy if exists "Delete own price items" on public.price_items;
create policy "Delete own price items" on public.price_items
  for delete to authenticated using (public.can_edit_venue(venue_id));

drop policy if exists "Read own cocktails" on public.cocktails;
drop policy if exists "Read venue cocktails" on public.cocktails;
create policy "Read venue cocktails" on public.cocktails
  for select to authenticated using (public.can_view_venue(venue_id));
drop policy if exists "Add own cocktails" on public.cocktails;
create policy "Add own cocktails" on public.cocktails
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_edit_venue(venue_id));
drop policy if exists "Edit own cocktails" on public.cocktails;
create policy "Edit own cocktails" on public.cocktails
  for update to authenticated
  using (public.can_edit_venue(venue_id))
  with check (public.can_edit_venue(venue_id));
drop policy if exists "Delete own cocktails" on public.cocktails;
create policy "Delete own cocktails" on public.cocktails
  for delete to authenticated using (public.can_edit_venue(venue_id));

-- 7. Counts: everyone in the venue reads them and may count. Staff change only their own counts.
drop policy if exists "Read own counts" on public.inventory_counts;
drop policy if exists "Read venue counts" on public.inventory_counts;
create policy "Read venue counts" on public.inventory_counts
  for select to authenticated using (public.can_view_venue(venue_id));
drop policy if exists "Add own counts" on public.inventory_counts;
create policy "Add own counts" on public.inventory_counts
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_view_venue(venue_id) and public.inventory_allowed(venue_id));
drop policy if exists "Edit own counts" on public.inventory_counts;
create policy "Edit own counts" on public.inventory_counts
  for update to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)))
  with check (
    public.inventory_allowed(venue_id)
    and (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)))
  );
drop policy if exists "Delete own counts" on public.inventory_counts;
create policy "Delete own counts" on public.inventory_counts
  for delete to authenticated
  using (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id)));

-- 8. Deliveries (from invoices): everyone reads them; the owner and managers add and remove them,
-- always for a bottle on the same venue's list.
drop policy if exists "Read own deliveries" on public.deliveries;
drop policy if exists "Read venue deliveries" on public.deliveries;
create policy "Read venue deliveries" on public.deliveries
  for select to authenticated using (public.can_view_venue(venue_id));
drop policy if exists "Add own deliveries" on public.deliveries;
create policy "Add own deliveries" on public.deliveries
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and public.can_edit_venue(venue_id)
    and public.inventory_allowed(venue_id)
    and exists (select 1 from public.price_items p where p.id = price_item_id and p.venue_id = deliveries.venue_id)
  );
drop policy if exists "Delete own deliveries" on public.deliveries;
create policy "Delete own deliveries" on public.deliveries
  for delete to authenticated using (public.can_edit_venue(venue_id));

-- 9. The team list and invite links.
grant select, update, delete on table public.venue_members to authenticated;
grant select, insert, delete on table public.venue_invites to authenticated;
grant select, insert, update, delete on table public.venue_members to service_role;
grant select, insert, delete on table public.venue_invites to service_role;
alter table public.venue_members enable row level security;
alter table public.venue_invites enable row level security;

-- Everyone in a venue sees who else is in it. Members join only through accept_venue_invite().
drop policy if exists "Read venue team" on public.venue_members;
create policy "Read venue team" on public.venue_members
  for select to authenticated using (public.can_view_venue(venue_id));
-- Only the owner changes roles.
drop policy if exists "Owner sets roles" on public.venue_members;
create policy "Owner sets roles" on public.venue_members
  for update to authenticated
  using (public.venue_role(venue_id) = 'owner')
  with check (public.venue_role(venue_id) = 'owner');
-- The owner removes anyone, a manager removes Staff, and anyone can leave.
drop policy if exists "Remove from team" on public.venue_members;
create policy "Remove from team" on public.venue_members
  for delete to authenticated
  using (
    public.venue_role(venue_id) = 'owner'
    or (public.venue_role(venue_id) = 'manager' and role = 'staff')
    or (select auth.uid()) = user_id
  );

-- The owner and managers see and delete the venue's links. The owner invites either role; a
-- manager invites Staff only.
drop policy if exists "Read venue invites" on public.venue_invites;
create policy "Read venue invites" on public.venue_invites
  for select to authenticated using (public.can_edit_venue(venue_id));
drop policy if exists "Create venue invites" on public.venue_invites;
create policy "Create venue invites" on public.venue_invites
  for insert to authenticated
  with check (
    (select auth.uid()) = created_by
    and (public.venue_role(venue_id) = 'owner' or (public.venue_role(venue_id) = 'manager' and role = 'staff'))
  );
drop policy if exists "Delete venue invites" on public.venue_invites;
create policy "Delete venue invites" on public.venue_invites
  for delete to authenticated using (public.can_edit_venue(venue_id));

-- What an invite link is for, before signing in: the venue's name and the role. Nothing else.
create or replace function public.invite_preview(t text)
returns table (venue_name text, role text, expired boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select v.name, i.role, i.expires_at <= now()
  from public.venue_invites i join public.venues v on v.id = i.venue_id
  where i.token = t;
$$;
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

-- Joining: a signed-in person with a live link becomes a member. Someone already in the venue
-- keeps the higher role; the owner opening their own link changes nothing.
create or replace function public.accept_venue_invite(t text)
returns table (venue_id uuid, venue_name text, role text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  inv public.venue_invites%rowtype;
  current_role_name text;
begin
  if me is null then
    raise exception 'Sign in first, then open the link again.';
  end if;
  select * into inv from public.venue_invites i where i.token = t;
  if not found then
    raise exception 'This invite link isn''t valid. Ask for a new one.';
  end if;
  if inv.expires_at <= now() then
    raise exception 'This invite link has expired. Ask for a new one.';
  end if;
  current_role_name := (
    select case when v.user_id = me then 'owner' else (select m.role from public.venue_members m where m.venue_id = v.id and m.user_id = me) end
    from public.venues v where v.id = inv.venue_id
  );
  if current_role_name is null then
    insert into public.venue_members (venue_id, user_id, role, email)
    values (inv.venue_id, me, inv.role, coalesce((select u.email from auth.users u where u.id = me), ''));
    current_role_name := inv.role;
  elsif current_role_name = 'staff' and inv.role = 'manager' then
    update public.venue_members m set role = 'manager' where m.venue_id = inv.venue_id and m.user_id = me;
    current_role_name := 'manager';
  end if;
  return query select v.id, v.name, current_role_name from public.venues v where v.id = inv.venue_id;
end;
$$;
revoke all on function public.accept_venue_invite(text) from public;
grant execute on function public.accept_venue_invite(text) to authenticated;

-- The team for one venue, owner first, with emails. Only for people in the venue.
create or replace function public.venue_team(v uuid)
returns table (user_id uuid, email text, role text, joined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select team.user_id, team.email, team.role, team.joined_at from (
    select ven.user_id as user_id, coalesce(u.email, '') as email, 'owner'::text as role, ven.created_at as joined_at
    from public.venues ven left join auth.users u on u.id = ven.user_id
    where ven.id = v
    union all
    select m.user_id, m.email, m.role, m.joined_at
    from public.venue_members m
    where m.venue_id = v
  ) team
  where public.venue_role(v) is not null
  order by case team.role when 'owner' then 0 when 'manager' then 1 else 2 end, team.joined_at;
$$;
revoke all on function public.venue_team(uuid) from public;
grant execute on function public.venue_team(uuid) to authenticated;
