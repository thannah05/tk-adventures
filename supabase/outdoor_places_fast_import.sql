-- TK Adventure Co.: faster outdoor-places import that fits the Free plan 500 MB cap.
-- Apply after outdoor_places.sql. Safe to run more than once.
--
-- Staging is UNLOGGED while the importer COPYs rows. The commit function marks
-- the swapped live table LOGGED and leaves the emptied staging table UNLOGGED.

alter table public.outdoor_places_staging set unlogged;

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

  alter table public.outdoor_places rename to outdoor_places_old;
  alter table public.outdoor_places_staging rename to outdoor_places;
  alter table public.outdoor_places_old rename to outdoor_places_staging;

  alter table public.outdoor_places set logged;
  alter table public.outdoor_places enable row level security;
  revoke all on table public.outdoor_places from public, anon, authenticated;
  grant select on table public.outdoor_places to anon, authenticated;
  grant all on table public.outdoor_places to service_role;
  drop policy if exists outdoor_places_public_read on public.outdoor_places;
  create policy outdoor_places_public_read on public.outdoor_places
    for select to anon, authenticated
    using (true);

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
