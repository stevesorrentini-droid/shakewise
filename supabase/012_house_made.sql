-- Shakewise: house-made ingredients and batches (syrups, infusions, batched cocktails).
-- A house-made recipe is a cocktail record with a yield; it's used in drinks like a bottle.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

alter table public.cocktails
  add column if not exists batch jsonb;

alter table public.cocktails drop constraint if exists cocktails_batch_check;
alter table public.cocktails
  add constraint cocktails_batch_check check (batch is null or (jsonb_typeof(batch) = 'object' and octet_length(batch::text) <= 500));
