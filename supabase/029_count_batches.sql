-- Shakewise: batches on inventory counts.
-- House-made recipes (syrups, infusions) and cocktails batched for service are counted like bottles.
-- Each count keeps what was in its batches that day, so liquor sitting in a batch counts as on hand.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

alter table public.inventory_counts
  add column if not exists batches jsonb not null default '[]'::jsonb;

alter table public.inventory_counts drop constraint if exists inventory_counts_batches_check;
alter table public.inventory_counts
  add constraint inventory_counts_batches_check
  check (jsonb_typeof(batches) = 'array' and jsonb_array_length(batches) <= 500);
