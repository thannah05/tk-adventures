-- TK Adventure Co. pre-loaded US outdoor map places.
-- Categories: camp, hiking (trailheads + named trails), ohv, emergency, mustsee.
-- Fuel / restaurants / repair stay on the on-demand public.map_cells cache.
-- Public read-only. Writes only by service_role (import job).
-- Safe to run more than once.

create table if not exists public.outdoor_places (
  osm_type    text             not null,
  osm_id      bigint           not null,
  category    text             not null,
  subtype     text,
  name        text             not null,
  lat         double precision not null,
  lon         double precision not null,
  cell_x      integer          not null,
  cell_y      integer          not null,
  ele_m       real,
  tags        jsonb            not null default '{}'::jsonb,
  geometry    jsonb,
  imported_at timestamptz      not null default now(),
  primary key (osm_type, osm_id),
  constraint outdoor_places_osm_type check (osm_type in ('node', 'way')),
  constraint outdoor_places_category check (category in ('camp', 'hiking', 'ohv', 'emergency', 'mustsee')),
  constraint outdoor_places_name_len check (char_length(name) between 1 and 200),
  constraint outdoor_places_lat check (lat between 17.5 and 72.5),
  constraint outdoor_places_lon check (lon between -180 and -64.5),
  constraint outdoor_places_cell check (
    cell_x between -720 and -261 and cell_y between 72 and 287
  ),
  constraint outdoor_places_tags_object check (jsonb_typeof(tags) = 'object'),
  constraint outdoor_places_geometry_array check (geometry is null or jsonb_typeof(geometry) = 'array')
);

comment on table public.outdoor_places is
  'Pre-loaded US outdoor OSM places for the live map. Refreshed every three days. Public read; writes by service_role only. tags.photo holds a compact Wikimedia Commons filename when one was resolved at import time; image bytes are not stored.';

create index if not exists outdoor_places_cell_idx
  on public.outdoor_places (cell_x, cell_y);
create index if not exists outdoor_places_cell_cat_idx
  on public.outdoor_places (cell_x, cell_y, category);

-- Staging table used by the importer. Never exposed to anon/authenticated.
create table if not exists public.outdoor_places_staging (
  osm_type    text             not null,
  osm_id      bigint           not null,
  category    text             not null,
  subtype     text,
  name        text             not null,
  lat         double precision not null,
  lon         double precision not null,
  cell_x      integer          not null,
  cell_y      integer          not null,
  ele_m       real,
  tags        jsonb            not null default '{}'::jsonb,
  geometry    jsonb,
  imported_at timestamptz      not null default now(),
  primary key (osm_type, osm_id)
);

comment on table public.outdoor_places_staging is
  'Import staging for outdoor_places. Swapped into outdoor_places only after a successful nationwide import.';

create table if not exists public.outdoor_places_meta (
  id           integer primary key default 1 check (id = 1),
  imported_at  timestamptz,
  place_count  integer not null default 0,
  counts       jsonb   not null default '{}'::jsonb,
  source       text,
  notes        text
);

comment on table public.outdoor_places_meta is
  'One-row status for the pre-loaded outdoor places import.';

insert into public.outdoor_places_meta (id) values (1)
on conflict (id) do nothing;

-- One-time import secret for the outdoor-places-import Edge Function.
-- No grants to anon/authenticated. The function reads it with service_role.
create table if not exists public.outdoor_places_import_auth (
  id          integer primary key default 1 check (id = 1),
  secret_hash text,
  expires_at  timestamptz
);

alter table public.outdoor_places enable row level security;
alter table public.outdoor_places_staging enable row level security;
alter table public.outdoor_places_meta enable row level security;
alter table public.outdoor_places_import_auth enable row level security;

revoke all on table public.outdoor_places from public, anon, authenticated;
revoke all on table public.outdoor_places_staging from public, anon, authenticated;
revoke all on table public.outdoor_places_meta from public, anon, authenticated;
revoke all on table public.outdoor_places_import_auth from public, anon, authenticated;

grant select on table public.outdoor_places to anon, authenticated;
grant select on table public.outdoor_places_meta to anon, authenticated;
grant all on table public.outdoor_places to service_role;
grant all on table public.outdoor_places_staging to service_role;
grant all on table public.outdoor_places_meta to service_role;
grant all on table public.outdoor_places_import_auth to service_role;

drop policy if exists outdoor_places_public_read on public.outdoor_places;
create policy outdoor_places_public_read on public.outdoor_places
  for select to anon, authenticated
  using (true);

drop policy if exists outdoor_places_meta_public_read on public.outdoor_places_meta;
create policy outdoor_places_meta_public_read on public.outdoor_places_meta
  for select to anon, authenticated
  using (true);

-- Return capped outdoor places for the same 0.25° cells the map already uses.
-- SECURITY INVOKER so RLS on outdoor_places still applies.
create or replace function public.outdoor_places_for_cells(p_x integer[], p_y integer[])
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  n integer;
  i integer;
  result jsonb := '{}'::jsonb;
  imported timestamptz;
  total integer;
begin
  if p_x is null or p_y is null or array_length(p_x, 1) is null then
    raise exception 'p_x and p_y must be non-empty arrays';
  end if;
  if array_length(p_x, 1) <> array_length(p_y, 1) then
    raise exception 'p_x and p_y must be the same length';
  end if;
  n := array_length(p_x, 1);
  if n > 16 then
    raise exception 'too many cells (max 16)';
  end if;

  select m.imported_at, m.place_count into imported, total
    from public.outdoor_places_meta m
   where m.id = 1;

  for i in 1..n loop
    result := result || jsonb_build_object(
      p_x[i]::text || ':' || p_y[i]::text,
      jsonb_build_object(
        'places', coalesce((
          with ranked as (
            select
              p.osm_type as type,
              p.osm_id as id,
              p.lat,
              p.lon,
              p.category as cat,
              p.tags,
              p.geometry,
              row_number() over (
                partition by
                  case
                    when p.category = 'hiking' and p.geometry is not null then 'path'
                    when p.tags->>'natural' = 'peak' then 'peak'
                    else p.category
                  end
                order by
                  case when p.tags->>'natural' = 'peak' then coalesce(p.ele_m, 0) end desc nulls last,
                  case when p.geometry is not null then jsonb_array_length(p.geometry) end desc nulls last,
                  p.name
              ) as rn
            from public.outdoor_places p
            where p.cell_x = p_x[i] and p.cell_y = p_y[i]
          )
          select coalesce(jsonb_agg(
            jsonb_strip_nulls(jsonb_build_object(
              'type', r.type,
              'id', r.id,
              'lat', r.lat,
              'lon', r.lon,
              'cat', r.cat,
              'tags', r.tags,
              'geometry', r.geometry
            ))
          ), '[]'::jsonb)
          from ranked r
          where
            (r.cat = 'camp' and r.rn <= 60) or
            (r.cat = 'hiking' and r.geometry is null and r.rn <= 80) or
            (r.cat = 'hiking' and r.geometry is not null and r.rn <= 25) or
            (r.cat = 'ohv' and r.rn <= 40) or
            (r.cat = 'emergency' and r.rn <= 40) or
            (r.cat = 'mustsee' and r.tags->>'natural' is distinct from 'peak' and r.rn <= 70) or
            (r.tags->>'natural' = 'peak' and r.rn <= 12)
        ), '[]'::jsonb),
        'fetched_at', imported,
        'cached', true,
        'stale', false
      )
    );
  end loop;

  return jsonb_build_object(
    'cells', result,
    'gridDeg', 0.25,
    'imported_at', imported,
    'place_count', coalesce(total, 0)
  );
end;
$$;

revoke all on function public.outdoor_places_for_cells(integer[], integer[]) from public;
grant execute on function public.outdoor_places_for_cells(integer[], integer[]) to anon, authenticated, service_role;

-- Replace live outdoor_places with staging in one transaction.
-- Called only after the importer finishes a complete nationwide load.
create or replace function public.outdoor_places_commit_import(p_source text, p_notes text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  staging_count integer;
  camp_n integer;
  hiking_n integer;
  emergency_n integer;
  mustsee_n integer;
  count_map jsonb;
begin
  select count(*) into staging_count from public.outdoor_places_staging;
  select count(*) into camp_n from public.outdoor_places_staging where category = 'camp';
  select count(*) into hiking_n from public.outdoor_places_staging where category = 'hiking';
  select count(*) into emergency_n from public.outdoor_places_staging where category = 'emergency';
  select count(*) into mustsee_n from public.outdoor_places_staging where category = 'mustsee';

  if staging_count < 20000 or camp_n < 1000 or hiking_n < 1000 or emergency_n < 1000 or mustsee_n < 1000 then
    raise exception 'outdoor places import failed validation (total=%, camp=%, hiking=%, emergency=%, mustsee=%)',
      staging_count, camp_n, hiking_n, emergency_n, mustsee_n;
  end if;

  select jsonb_object_agg(category, n) into count_map
    from (
      select category, count(*)::integer as n
        from public.outdoor_places_staging
       group by category
    ) s;

  -- Rename-swap is atomic and avoids statement timeouts on a 400k-row copy.
  -- Indexes are created by outdoor_places_prepare_staging() before this call.
  alter table public.outdoor_places rename to outdoor_places_old;
  alter table public.outdoor_places_staging rename to outdoor_places;
  alter table public.outdoor_places_old rename to outdoor_places_staging;

  alter table public.outdoor_places enable row level security;
  revoke all on table public.outdoor_places from public, anon, authenticated;
  grant select on table public.outdoor_places to anon, authenticated;
  grant all on table public.outdoor_places to service_role;
  drop policy if exists outdoor_places_public_read on public.outdoor_places;
  create policy outdoor_places_public_read on public.outdoor_places
    for select to anon, authenticated
    using (true);

  -- The load table may have been UNLOGGED. The live table must be logged.
  alter table public.outdoor_places set logged;

  truncate public.outdoor_places_staging;
  alter table public.outdoor_places_staging set unlogged;
  alter table public.outdoor_places_staging enable row level security;
  revoke all on table public.outdoor_places_staging from public, anon, authenticated;
  grant all on table public.outdoor_places_staging to service_role;
  drop policy if exists outdoor_places_public_read on public.outdoor_places_staging;

  alter table public.outdoor_places drop constraint if exists outdoor_places_osm_type;
  alter table public.outdoor_places add constraint outdoor_places_osm_type check (osm_type in ('node', 'way'));
  alter table public.outdoor_places drop constraint if exists outdoor_places_category;
  alter table public.outdoor_places add constraint outdoor_places_category check (category in ('camp', 'hiking', 'ohv', 'emergency', 'mustsee'));
  alter table public.outdoor_places drop constraint if exists outdoor_places_name_len;
  alter table public.outdoor_places add constraint outdoor_places_name_len check (char_length(name) between 1 and 200);
  alter table public.outdoor_places drop constraint if exists outdoor_places_lat;
  alter table public.outdoor_places add constraint outdoor_places_lat check (lat between 17.5 and 72.5);
  alter table public.outdoor_places drop constraint if exists outdoor_places_lon;
  alter table public.outdoor_places add constraint outdoor_places_lon check (lon between -180 and -64.5);
  alter table public.outdoor_places drop constraint if exists outdoor_places_cell;
  alter table public.outdoor_places add constraint outdoor_places_cell check (
    cell_x between -720 and -261 and cell_y between 72 and 287
  );
  alter table public.outdoor_places drop constraint if exists outdoor_places_tags_object;
  alter table public.outdoor_places add constraint outdoor_places_tags_object check (jsonb_typeof(tags) = 'object');
  alter table public.outdoor_places drop constraint if exists outdoor_places_geometry_array;
  alter table public.outdoor_places add constraint outdoor_places_geometry_array check (geometry is null or jsonb_typeof(geometry) = 'array');

  update public.outdoor_places_meta
     set imported_at = now(),
         place_count = staging_count,
         counts = coalesce(count_map, '{}'::jsonb),
         source = p_source,
         notes = p_notes
   where id = 1;

  return jsonb_build_object('place_count', staging_count, 'counts', count_map, 'imported_at', now());
end;
$$;

revoke all on function public.outdoor_places_commit_import(text, text) from public, anon, authenticated;
grant execute on function public.outdoor_places_commit_import(text, text) to service_role;

create or replace function public.outdoor_places_prepare_staging()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  create index if not exists outdoor_places_staging_cell_idx
    on public.outdoor_places_staging (cell_x, cell_y);
  create index if not exists outdoor_places_staging_cell_cat_idx
    on public.outdoor_places_staging (cell_x, cell_y, category);
end;
$$;

revoke all on function public.outdoor_places_prepare_staging() from public, anon, authenticated;
grant execute on function public.outdoor_places_prepare_staging() to service_role;

create or replace function public.outdoor_places_reset_staging()
returns void
language sql
security invoker
set search_path = ''
as $$
  truncate public.outdoor_places_staging;
$$;

revoke all on function public.outdoor_places_reset_staging() from public, anon, authenticated;
grant execute on function public.outdoor_places_reset_staging() to service_role;
