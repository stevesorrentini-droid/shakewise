-- Shakewise: fix the date on an invoice already filed on Invoices & sales.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run, after 025. Run it BEFORE pushing the code.
-- Safe to run again.
--
-- Only the invoice date can be changed, and only by a manager or owner of the venue, or by whoever
-- uploaded it (the same people who can remove one). The day it's filed under follows: the new date,
-- or the upload day when the date is cleared. Nothing else on a filed invoice or sales report changes.

grant update (invoice_date) on table public.upload_history to authenticated;

drop policy if exists "Fix invoice dates" on public.upload_history;
create policy "Fix invoice dates" on public.upload_history
  for update to authenticated
  using (kind = 'invoice' and (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id))))
  with check (kind = 'invoice' and (public.can_edit_venue(venue_id) or ((select auth.uid()) = user_id and public.can_view_venue(venue_id))));

create or replace function public.upload_history_file_by_invoice_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.invoice_date is distinct from old.invoice_date then
    if new.kind <> 'invoice' then
      raise exception 'Only an invoice has an invoice date.';
    end if;
    if new.invoice_date is not null and (new.invoice_date > current_date + 1 or new.invoice_date < date '2000-01-01') then
      raise exception 'That date can''t be right: pick the date printed on the invoice.';
    end if;
    new.doc_date := coalesce(new.invoice_date, (new.created_at at time zone 'America/New_York')::date);
  end if;
  return new;
end;
$$;

drop trigger if exists upload_history_file_by_invoice_date on public.upload_history;
create trigger upload_history_file_by_invoice_date
  before update on public.upload_history
  for each row execute function public.upload_history_file_by_invoice_date();

notify pgrst, 'reload schema';
