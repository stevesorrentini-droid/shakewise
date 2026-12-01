-- Shakewise: menu prices for saved bottles, so Menu check-up can flag pours over target.
-- menu_price = what you charge for one pour (or one can/bottle of beer).
-- pour_oz    = the pour size, when it isn't the usual (1.5 oz spirit, 5 oz wine, 3 oz sake, 16 oz draft).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Run it BEFORE pushing the code.

alter table public.price_items
  add column if not exists menu_price numeric(10, 2)
    check (menu_price is null or (menu_price >= 0 and menu_price <= 100000));

alter table public.price_items
  add column if not exists pour_oz numeric(6, 2)
    check (pour_oz is null or (pour_oz > 0 and pour_oz <= 64));
