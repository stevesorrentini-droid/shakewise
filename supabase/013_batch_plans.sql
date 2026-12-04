-- Shakewise: batching a cocktail for service (the Batches tab). Each plan says which container
-- (or how many drinks), how much water for dilution, and what's added at service. Kept on the cocktail.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

alter table public.cocktails
  add column if not exists batch_plans jsonb;

alter table public.cocktails drop constraint if exists cocktails_batch_plans_check;
alter table public.cocktails
  add constraint cocktails_batch_plans_check check (
    batch_plans is null or (jsonb_typeof(batch_plans) = 'array' and jsonb_array_length(batch_plans) <= 10 and octet_length(batch_plans::text) <= 20000)
  );
