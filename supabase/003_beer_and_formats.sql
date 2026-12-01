-- Shakewise: let the price list hold beer (draft kegs and cases of bottles/cans).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

-- Beer joins spirits, wine and sake.
alter table public.price_items drop constraint if exists price_items_category_check;
alter table public.price_items add constraint price_items_category_check
  check (category in ('spirit', 'wine', 'sake', 'beer'));

-- How it's bought: a bottle, a draft keg, or a case of bottles/cans.
alter table public.price_items add column if not exists format text not null default 'bottle';
alter table public.price_items drop constraint if exists price_items_format_check;
alter table public.price_items add constraint price_items_format_check
  check (format in ('bottle', 'keg', 'case'));

-- For a case: how many bottles/cans are in it (size_ml is then the size of one can).
alter table public.price_items add column if not exists units_per_case integer;
alter table public.price_items drop constraint if exists price_items_units_per_case_check;
alter table public.price_items add constraint price_items_units_per_case_check
  check (
    (format = 'case' and units_per_case between 1 and 500)
    or (format <> 'case' and units_per_case is null)
  );

-- Kegs are big: a half barrel is about 58,674 ml.
alter table public.price_items drop constraint if exists price_items_size_ml_check;
alter table public.price_items add constraint price_items_size_ml_check
  check (size_ml > 0 and size_ml <= 70000);
