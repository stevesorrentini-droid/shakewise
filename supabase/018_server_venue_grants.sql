-- Shakewise: let the server (secret key = service_role) read venues and bottles.
-- This project doesn't grant new tables to service_role by itself (see 016). Without this, every
-- server route that works out "which venue is this for?" got "permission denied" on venues and fell
-- back to no venue: counting by voice said "Add bottles to your price list first", and checkout
-- said "Pick a venue first". Voice counting also reads the venue's bottles from price_items.
-- Already run in production (Dec 11, 2026). Safe to run again.
grant select on table public.venues to service_role;
grant select on table public.price_items to service_role;
