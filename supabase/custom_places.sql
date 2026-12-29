-- TK Adventure Co.: master-curated custom map places.
-- Anyone can read published rows. Only the master account can insert, update, or delete.
-- Apply this file in the Supabase SQL editor (or psql) after account_types.sql.
-- Safe to run more than once.

create table if not exists public.custom_places (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  kind         text not null,
  category     text not null,
  subtype      text,
  camp_kind    text,
  ohv_kind     text,
  place_kind   text,
  lat          double precision not null,
  lon          double precision not null,
  cell_x       integer not null,
  cell_y       integer not null,
  description  text,
  url          text,
  published    boolean not null default true,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint custom_places_name_len check (char_length(name) between 1 and 120),
  constraint custom_places_kind check (kind in (
    'campground', 'dispersed', 'rv',
    'ohv_park', 'ohv_trail', 'boh',
    'emergency', 'mustsee', 'hiking',
    'hazard', 'other'
  )),
  constraint custom_places_category check (category in ('camp', 'hiking', 'ohv', 'emergency', 'mustsee')),
  constraint custom_places_camp_kind check (camp_kind is null or camp_kind in ('camp', 'dispersed', 'rv')),
  constraint custom_places_ohv_kind check (ohv_kind is null or ohv_kind in ('park', 'trail')),
  constraint custom_places_place_kind check (place_kind is null or place_kind in ('boh')),
  constraint custom_places_subtype_len check (subtype is null or char_length(subtype) <= 80),
  constraint custom_places_description_len check (description is null or char_length(description) <= 2000),
  constraint custom_places_url check (
    url is null or (char_length(url) <= 500 and url ~* '^https?://')
  ),
  constraint custom_places_lat check (lat between 17.5 and 72.5),
  constraint custom_places_lon check (lon between -180 and -64.5),
  constraint custom_places_cell check (
    cell_x between -720 and -261 and cell_y between 72 and 287
  )
);

comment on table public.custom_places is
  'Master-added US map pins. Public read when published; writes by master only.';

create index if not exists custom_places_cell_idx
  on public.custom_places (cell_x, cell_y);
create index if not exists custom_places_published_cell_idx
  on public.custom_places (cell_x, cell_y)
  where published;
create index if not exists custom_places_created_by_idx
  on public.custom_places (created_by);

create or replace function public.custom_places_set_derived()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.cell_x := floor(new.lon / 0.25);
  new.cell_y := floor(new.lat / 0.25);
  new.updated_at := now();
  if new.kind = 'campground' then
    new.category := 'camp'; new.camp_kind := 'camp'; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Campground');
  elsif new.kind = 'dispersed' then
    new.category := 'camp'; new.camp_kind := 'dispersed'; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Dispersed camping');
  elsif new.kind = 'rv' then
    new.category := 'camp'; new.camp_kind := 'rv'; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'RV park');
  elsif new.kind = 'ohv_park' then
    new.category := 'ohv'; new.camp_kind := null; new.ohv_kind := 'park'; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Off-Road Park');
  elsif new.kind = 'ohv_trail' then
    new.category := 'ohv'; new.camp_kind := null; new.ohv_kind := 'trail'; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Off-road trail');
  elsif new.kind = 'boh' then
    new.category := 'ohv'; new.camp_kind := null; new.ohv_kind := 'trail'; new.place_kind := 'boh';
    new.subtype := coalesce(nullif(new.subtype, ''), 'Jeep Badge of Honor');
  elsif new.kind = 'emergency' then
    new.category := 'emergency'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Emergency services');
  elsif new.kind = 'mustsee' then
    new.category := 'mustsee'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Must-see site');
  elsif new.kind = 'hiking' then
    new.category := 'hiking'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Hiking trail');
  elsif new.kind = 'hazard' then
    new.category := 'emergency'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Trail hazard / closure');
  elsif new.kind = 'other' then
    new.category := 'mustsee'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Other');
  end if;
  if tg_op = 'INSERT' and new.created_by is null then
    new.created_by := (select auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists custom_places_set_derived on public.custom_places;
create trigger custom_places_set_derived
  before insert or update on public.custom_places
  for each row execute function public.custom_places_set_derived();

alter table public.custom_places enable row level security;

revoke all on table public.custom_places from public, anon, authenticated;
grant select on table public.custom_places to anon, authenticated;
grant insert, update, delete on table public.custom_places to authenticated;
grant all on table public.custom_places to service_role;

drop policy if exists custom_places_public_read on public.custom_places;
create policy custom_places_public_read on public.custom_places
  for select to anon, authenticated
  using (published = true or (select public.tk_is_master()));

drop policy if exists custom_places_master_insert on public.custom_places;
create policy custom_places_master_insert on public.custom_places
  for insert to authenticated
  with check ((select public.tk_is_master()));

drop policy if exists custom_places_master_update on public.custom_places;
create policy custom_places_master_update on public.custom_places
  for update to authenticated
  using ((select public.tk_is_master()))
  with check ((select public.tk_is_master()));

drop policy if exists custom_places_master_delete on public.custom_places;
create policy custom_places_master_delete on public.custom_places
  for delete to authenticated
  using ((select public.tk_is_master()));

-- Return published custom places for the same 0.25° cells the map already loads.
create or replace function public.custom_places_for_cells(p_x integer[], p_y integer[])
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
begin
  if p_x is null or p_y is null or array_length(p_x, 1) is null then
    raise exception 'p_x and p_y must be non-empty arrays';
  end if;
  if array_length(p_x, 1) <> array_length(p_y, 1) then
    raise exception 'p_x and p_y must be the same length';
  end if;
  n := array_length(p_x, 1);
  if n > 36 then
    raise exception 'too many cells (max 36)';
  end if;

  for i in 1..n loop
    result := result || jsonb_build_object(
      p_x[i]::text || ':' || p_y[i]::text,
      coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'id', p.id,
          'name', p.name,
          'kind', p.kind,
          'category', p.category,
          'subtype', p.subtype,
          'camp_kind', p.camp_kind,
          'ohv_kind', p.ohv_kind,
          'place_kind', p.place_kind,
          'lat', p.lat,
          'lon', p.lon,
          'description', p.description,
          'url', p.url
        )) order by p.name)
        from public.custom_places p
        where p.published
          and p.cell_x = p_x[i]
          and p.cell_y = p_y[i]
      ), '[]'::jsonb)
    );
  end loop;

  return jsonb_build_object('cells', result, 'gridDeg', 0.25);
end;
$$;

revoke all on function public.custom_places_for_cells(integer[], integer[]) from public;
grant execute on function public.custom_places_for_cells(integer[], integer[]) to anon, authenticated, service_role;
