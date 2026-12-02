-- Shakewise: staff spec for each cocktail (glass, ice, method, garnish, steps), for printable spec sheets.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

alter table public.cocktails
  add column if not exists spec jsonb not null default '{}'::jsonb;

alter table public.cocktails drop constraint if exists cocktails_spec_check;
alter table public.cocktails
  add constraint cocktails_spec_check check (jsonb_typeof(spec) = 'object' and octet_length(spec::text) <= 8000);
