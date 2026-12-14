-- Shakewise: Invoices & sales shows both the date printed on an invoice and when it was uploaded.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run, after 024. Run it BEFORE pushing the code.
-- Safe to run again.
--
-- doc_date is the day an invoice is filed under (its printed date, or the upload day when none was
-- read). invoice_date keeps the printed date on its own, so the tab can tell "dated Nov 28, uploaded
-- Dec 14" from "no date on it". created_at is when it was uploaded. Invoices read back from before
-- the tab (024) have no invoice_date: the printed date wasn't kept then.

alter table public.upload_history add column if not exists invoice_date date;

-- Invoices filed by the app before this column: their doc_date was the printed date unless none was
-- read, in which case it is the upload day. Only a doc_date before the upload day is surely printed.
update public.upload_history
set invoice_date = doc_date
where kind = 'invoice'
  and source_key is null
  and invoice_date is null
  and doc_date < (created_at at time zone 'America/New_York')::date;

notify pgrst, 'reload schema';
