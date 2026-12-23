-- Shakewise: Menu check-up split into lists (Full menu, Signature cocktails, Wine list, Beer list, N/A).
-- A cocktail says which menu it's on; a bottle can be marked non-alcoholic (N/A beer, wine or spirits).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

-- signature (the default when empty), classic (on the full menu only), or na (a mocktail).
alter table public.cocktails
  add column if not exists menu_section text;
alter table public.cocktails drop constraint if exists cocktails_menu_section_check;
alter table public.cocktails
  add constraint cocktails_menu_section_check check (menu_section is null or menu_section in ('signature', 'classic', 'na'));

alter table public.price_items
  add column if not exists non_alcoholic boolean not null default false;
