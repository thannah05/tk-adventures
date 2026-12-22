-- TK Adventure Co. map scroll speedup: shared OSM grid-cell cache
-- Grid: fixed 0.25 degree cells. cell_x = floor(lon / 0.25), cell_y = floor(lat / 0.25)
-- Only the map-cells Edge Function (service_role) writes. Browsers may read.

create table if not exists public.map_cells (
  cell_x     integer     not null,
  cell_y     integer     not null,
  payload    jsonb       not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  hit_count  integer     not null default 0,
  primary key (cell_x, cell_y),
  constraint map_cells_payload_is_array check (jsonb_typeof(payload) = 'array'),
  constraint map_cells_us_bounds check (
    cell_x between -720 and -261 and cell_y between 72 and 287
  )
);

comment on table public.map_cells is
  'Shared cache of normalized OSM places per 0.25 degree grid cell (US only). Written only by the map-cells Edge Function with service_role.';

-- Supports cleanup / refresh sweeps of expired cells
create index if not exists map_cells_expires_at_idx on public.map_cells (expires_at);

-- RLS: public read, no client writes
alter table public.map_cells enable row level security;

revoke all on table public.map_cells from public, anon, authenticated;
grant select on table public.map_cells to anon, authenticated;
grant all on table public.map_cells to service_role;

drop policy if exists "map_cells_public_read" on public.map_cells;
create policy "map_cells_public_read" on public.map_cells
  for select to anon, authenticated
  using (true);

-- Hit counter bump used by the Edge Function after serving cached cells.
-- SECURITY INVOKER; executable only by service_role.
create or replace function public.map_cells_touch(p_x integer[], p_y integer[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.map_cells m
     set hit_count = m.hit_count + 1
    from unnest(p_x, p_y) as k(x, y)
   where m.cell_x = k.x and m.cell_y = k.y;
$$;

revoke all on function public.map_cells_touch(integer[], integer[]) from public, anon, authenticated;
grant execute on function public.map_cells_touch(integer[], integer[]) to service_role;
