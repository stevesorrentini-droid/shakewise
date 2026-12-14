-- Shakewise: Invoices & sales shows what came in before the tab existed.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run, after 023. Run it BEFORE pushing the code.
-- Safe to run again: each earlier invoice or count is filed once (source_key), and only from before
-- the venue's first invoice or sales report filed by the app itself, so nothing is filed twice.
--
-- What's there to read:
-- - Invoices: each saved invoice logged what it brought in (deliveries), one row per bottle, all
--   with the same time. Those rows together are the invoice: its vendor, its day, its bottles and
--   quantities. The price paid wasn't kept, so each line is priced at the bottle's cost now.
-- - Sales reports: what was sold went on a count (inventory_counts.sales). Each count with drinks
--   sold is filed as the period it closes (from the count before it), priced at today's menu prices.
-- Days are taken in US Eastern time.

alter table public.upload_history add column if not exists source_key text;
create unique index if not exists upload_history_source_key_idx on public.upload_history (source_key);

-- Earlier invoices, from deliveries.
insert into public.upload_history (venue_id, user_id, kind, doc_date, vendor, total, quantity, lines, created_at, source_key)
select
  g.venue_id,
  g.user_id,
  'invoice',
  (g.created_at at time zone 'America/New_York')::date,
  g.vendor,
  g.total,
  g.quantity,
  g.lines,
  g.created_at,
  g.source_key
from (
  select
    d.venue_id,
    (array_agg(d.user_id))[1] as user_id,
    d.vendor,
    d.created_at,
    round(sum(d.units * greatest(p.cost, 0)), 2) as total,
    sum(d.units) as quantity,
    jsonb_agg(
      jsonb_build_object('name', p.name, 'quantity', d.units, 'price', greatest(p.cost, 0), 'amount', round(d.units * greatest(p.cost, 0), 2))
      order by p.name
    ) as lines,
    'deliveries:' || d.venue_id || ':' || extract(epoch from d.created_at)::text as source_key
  from public.deliveries d
  join public.price_items p on p.id = d.price_item_id
  where d.venue_id is not null
    and d.created_at < coalesce(
      (select min(u.created_at) from public.upload_history u where u.venue_id = d.venue_id and u.kind = 'invoice' and u.source_key is null),
      'infinity'
    )
  group by d.venue_id, d.vendor, d.created_at
) g
on conflict (source_key) do nothing;

-- Earlier sales, from counts with drinks sold.
insert into public.upload_history (venue_id, user_id, kind, doc_date, date_from, total, quantity, lines, created_at, source_key)
select
  c.venue_id,
  c.user_id,
  'sales',
  (c.counted_at at time zone 'America/New_York')::date,
  (c.prev_at at time zone 'America/New_York')::date,
  coalesce(s.total, 0),
  coalesce(s.quantity, 0),
  coalesce(s.lines, '[]'::jsonb),
  c.created_at,
  'count:' || c.id
from (
  select ic.*, lag(ic.counted_at) over (partition by ic.venue_id order by ic.counted_at) as prev_at
  from public.inventory_counts ic
  where ic.venue_id is not null
) c
cross join lateral (
  select
    round(sum(l.sold * coalesce(l.price, 0)), 2) as total,
    sum(l.sold) as quantity,
    jsonb_agg(
      jsonb_build_object('name', l.name, 'quantity', l.sold, 'price', l.price, 'amount', case when l.price is null then null else round(l.sold * l.price, 2) end)
      order by l.sold * coalesce(l.price, 0) desc, l.sold desc
    ) as lines
  from (
    select
      coalesce(nullif(e->>'name', ''), e->>'key') as name,
      (e->>'sold')::numeric as sold,
      case split_part(e->>'key', ':', 1)
        when 'item' then (select p.menu_price from public.price_items p where p.id::text = split_part(e->>'key', ':', 2))
        when 'cocktail' then (select k.sell_price from public.cocktails k where k.id::text = split_part(e->>'key', ':', 2))
      end as price
    from jsonb_array_elements(c.sales) e
    where jsonb_typeof(e->'sold') = 'number' and (e->>'sold')::numeric > 0
  ) l
) s
where jsonb_array_length(c.sales) > 0
  and s.quantity > 0
  and (c.prev_at is null or c.prev_at <= c.counted_at)
  and c.created_at < coalesce(
    (select min(u.created_at) from public.upload_history u where u.venue_id = c.venue_id and u.kind = 'sales' and u.source_key is null),
    'infinity'
  )
on conflict (source_key) do nothing;

notify pgrst, 'reload schema';
