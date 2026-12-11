-- Shakewise: adding a venue works again (fixes 019_team_access.sql).
-- 019 let people read a venue when they're in it: can_view_venue(id). A brand-new venue isn't
-- visible to that check until the insert finishes, so "add a venue" (which reads the new row back)
-- was refused with a 403, in Shakewise and in Searwise. The owner can always read their own venue.
-- Already run in production (Dec 11, 2026). Safe to run again.
drop policy if exists "Read venues I'm in" on public.venues;
create policy "Read venues I'm in" on public.venues
  for select to authenticated using ((select auth.uid()) = user_id or public.can_view_venue(id));
