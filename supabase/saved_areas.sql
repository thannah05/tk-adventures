-- TK Adventure Co.: saved areas (trip/area folders) with free vs premium limits.
-- Apply after schema.sql, favorites.sql, account_types.sql, and master_admin.sql.
-- Safe to run more than once (idempotent).
--
-- Limits
--   Free:    3 saved areas, 8 favorites per area
--   Premium: 30 saved areas, unlimited favorites per area
-- Master and club accounts use the premium limits even when profiles.premium is false.
--
-- Premium is public.profiles.premium (boolean, default false). Signed-in users cannot
-- change it. The master toggles it with public.tk_admin_set_premium(). Billing can
-- set the same flag later through the service role / SQL editor; premium_source
-- records 'master' or 'billing'.
--
-- Existing favorites are grouped into auto-named areas by city/state (or "My favorites").
-- Those migrated areas count toward the limit. Users already over a free cap keep
-- their data; new creates are blocked until they are back under the cap.

-- ---------------------------------------------------------------- premium flag
alter table public.profiles add column if not exists premium boolean not null default false;
alter table public.profiles add column if not exists premium_source text;
alter table public.profiles add column if not exists premium_updated_at timestamptz;

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_premium_source_check'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles add constraint profiles_premium_source_check
      check (premium_source is null or premium_source in ('master', 'billing'));
  end if;
end $$;

create or replace function public.tk_profiles_guard_premium()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- API roles cannot set premium. Master changes go through tk_admin_set_premium().
  -- SQL editor / service role (no authenticated/anon) may set it for billing later.
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.premium := false;
      new.premium_source := null;
      new.premium_updated_at := null;
    else
      new.premium := old.premium;
      new.premium_source := old.premium_source;
      new.premium_updated_at := old.premium_updated_at;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tk_profiles_guard_premium() from public, anon, authenticated;

drop trigger if exists profiles_guard_premium on public.profiles;
create trigger profiles_guard_premium before insert or update on public.profiles
  for each row execute function public.tk_profiles_guard_premium();

-- ---------------------------------------------------------------- plan limits (null = unlimited)
create table if not exists public.tk_saved_area_limits (
  plan                     text primary key check (plan in ('free', 'premium')),
  max_areas                integer check (max_areas is null or max_areas >= 0),
  max_favorites_per_area   integer check (max_favorites_per_area is null or max_favorites_per_area >= 0)
);
alter table public.tk_saved_area_limits enable row level security;
drop policy if exists "saved_area_limits_read" on public.tk_saved_area_limits;
create policy "saved_area_limits_read" on public.tk_saved_area_limits
  for select to anon, authenticated using (true);
revoke all on public.tk_saved_area_limits from anon, authenticated;
grant select on public.tk_saved_area_limits to anon, authenticated;
insert into public.tk_saved_area_limits (plan, max_areas, max_favorites_per_area)
values ('free', 3, 8), ('premium', 30, null)
on conflict (plan) do update
  set max_areas = excluded.max_areas,
      max_favorites_per_area = excluded.max_favorites_per_area;

-- ---------------------------------------------------------------- saved areas
create table if not exists public.saved_areas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null,
  city        text,
  state       text,
  lat         double precision,
  lon         double precision,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint saved_areas_name_len check (char_length(name) between 1 and 80),
  constraint saved_areas_city_len check (city is null or char_length(city) <= 120),
  constraint saved_areas_state_code check (state is null or state ~ '^[A-Z]{2}$'),
  constraint saved_areas_lat_range check (lat is null or lat between -90 and 90),
  constraint saved_areas_lon_range check (lon is null or lon between -180 and 180)
);

create index if not exists saved_areas_user_name_idx on public.saved_areas (user_id, name);
create unique index if not exists saved_areas_user_lower_name_uidx
  on public.saved_areas (user_id, lower(btrim(name)));

drop trigger if exists saved_areas_set_updated_at on public.saved_areas;
create trigger saved_areas_set_updated_at before update on public.saved_areas
  for each row execute function public.tk_set_updated_at();

alter table public.saved_areas enable row level security;
drop policy if exists "saved_areas_select_own" on public.saved_areas;
drop policy if exists "saved_areas_insert_own" on public.saved_areas;
drop policy if exists "saved_areas_update_own" on public.saved_areas;
drop policy if exists "saved_areas_delete_own" on public.saved_areas;
create policy "saved_areas_select_own" on public.saved_areas
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "saved_areas_insert_own" on public.saved_areas
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "saved_areas_update_own" on public.saved_areas
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "saved_areas_delete_own" on public.saved_areas
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.saved_areas from anon;
grant select, insert, update, delete on public.saved_areas to authenticated;

-- favorites belong to one saved area
alter table public.favorites add column if not exists area_id uuid;
do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'favorites_area_id_fkey'
       and conrelid = 'public.favorites'::regclass
  ) then
    alter table public.favorites
      add constraint favorites_area_id_fkey
      foreign key (area_id) references public.saved_areas (id) on delete cascade;
  end if;
end $$;
create index if not exists favorites_area_id_idx on public.favorites (area_id);
create index if not exists favorites_user_area_idx on public.favorites (user_id, area_id);

-- ---------------------------------------------------------------- helpers
create or replace function public.tk_saved_area_plan(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_user is null then 'free'
    when exists (
      select 1 from public.profiles p
       where p.id = p_user
         and (p.premium or p.account_type in ('master', 'club'))
    ) then 'premium'
    else 'free'
  end;
$$;
revoke all on function public.tk_saved_area_plan(uuid) from public, anon, authenticated;
grant execute on function public.tk_saved_area_plan(uuid) to service_role;

create or replace function public.tk_saved_area_limit_message(p_kind text, p_plan text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_kind = 'areas' and p_plan = 'free' then
      'Free accounts can keep up to 3 saved areas. Premium raises that to 30.'
    when p_kind = 'areas' then
      'Premium accounts can keep up to 30 saved areas.'
    when p_kind = 'favorites' and p_plan = 'free' then
      'This area already has 8 favorites. Premium accounts can save unlimited favorites in an area.'
    else
      'This saved area is at its favorite limit.'
  end;
$$;
revoke all on function public.tk_saved_area_limit_message(text, text) from public, anon, authenticated;

create or replace function public.tk_saved_areas_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := (select auth.uid());
  v_plan text;
  lim public.tk_saved_area_limits;
  area_count int;
begin
  if uid is null then
    raise exception 'Sign in to see saved area limits.' using errcode = '28000';
  end if;
  v_plan := public.tk_saved_area_plan(uid);
  select * into lim from public.tk_saved_area_limits l where l.plan = v_plan;
  select count(*) into area_count from public.saved_areas where user_id = uid;
  return jsonb_build_object(
    'plan', v_plan,
    'premium', v_plan = 'premium',
    'areas_used', area_count,
    'areas_limit', lim.max_areas,
    'favorites_per_area_limit', lim.max_favorites_per_area
  );
end;
$$;
revoke all on function public.tk_saved_areas_status() from public, anon;
grant execute on function public.tk_saved_areas_status() to authenticated;

-- ---------------------------------------------------------------- enforce area ownership + limits
create or replace function public.tk_saved_areas_enforce_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := (select auth.uid());
  v_plan text;
  cap int;
  used int;
begin
  if uid is null then
    -- SQL editor / service role / migration
    if current_user not in ('authenticated', 'anon') then
      return new;
    end if;
    raise exception 'Sign in to save an area.' using errcode = '28000';
  end if;
  if new.user_id is distinct from uid then
    raise exception 'You can only save areas on your own account.' using errcode = '42501';
  end if;
  new.name := btrim(new.name);
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 21));
  v_plan := public.tk_saved_area_plan(uid);
  select max_areas into cap from public.tk_saved_area_limits l where l.plan = v_plan;
  select count(*) into used from public.saved_areas where user_id = uid;
  if cap is not null and used >= cap then
    raise exception '%', public.tk_saved_area_limit_message('areas', v_plan) using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.tk_saved_areas_enforce_limit() from public, anon, authenticated;

drop trigger if exists saved_areas_enforce_limit on public.saved_areas;
create trigger saved_areas_enforce_limit
  before insert on public.saved_areas
  for each row execute function public.tk_saved_areas_enforce_limit();

create or replace function public.tk_favorites_enforce_area()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := (select auth.uid());
  v_plan text;
  cap int;
  used int;
  area_owner uuid;
  fallback_name text;
begin
  if uid is null then
    if current_user not in ('authenticated', 'anon') then
      return new;
    end if;
    raise exception 'Sign in to save favorites.' using errcode = '28000';
  end if;
  if new.user_id is distinct from uid then
    raise exception 'You can only save favorites on your own account.' using errcode = '42501';
  end if;

  -- Older clients may omit area_id. Put the favorite in a matching or default area.
  if new.area_id is null then
    fallback_name := case
      when new.city is not null and btrim(new.city) <> '' and new.state is not null then btrim(new.city) || ', ' || new.state
      when new.city is not null and btrim(new.city) <> '' then btrim(new.city)
      when new.state is not null then new.state
      else 'My favorites'
    end;
    select id into new.area_id
      from public.saved_areas
     where user_id = uid and lower(btrim(name)) = lower(fallback_name)
     limit 1;
    if new.area_id is null then
      insert into public.saved_areas (user_id, name, city, state, lat, lon)
      values (uid, fallback_name, nullif(btrim(new.city), ''), new.state, new.lat, new.lon)
      returning id into new.area_id;
    end if;
  end if;

  select user_id into area_owner from public.saved_areas where id = new.area_id;
  if area_owner is null or area_owner is distinct from uid then
    raise exception 'Choose one of your saved areas.' using errcode = '42501';
  end if;

  -- Same-area updates (note, snapshot) skip the per-area cap.
  if tg_op = 'UPDATE' and old.area_id is not distinct from new.area_id then
    return new;
  end if;
  -- Re-saving the same place into the same area is an upsert, not a new favorite.
  if tg_op = 'INSERT' and exists (
    select 1 from public.favorites f
     where f.user_id = uid and f.item_key = new.item_key
  ) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || new.area_id::text, 22));
  v_plan := public.tk_saved_area_plan(uid);
  select max_favorites_per_area into cap from public.tk_saved_area_limits l where l.plan = v_plan;
  select count(*) into used from public.favorites where user_id = uid and area_id = new.area_id
    and (tg_op = 'INSERT' or id is distinct from new.id);
  if cap is not null and used >= cap then
    raise exception '%', public.tk_saved_area_limit_message('favorites', v_plan) using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.tk_favorites_enforce_area() from public, anon, authenticated;

drop trigger if exists favorites_enforce_area on public.favorites;
create trigger favorites_enforce_area
  before insert or update of area_id, user_id on public.favorites
  for each row execute function public.tk_favorites_enforce_area();

-- Keep area_id required after the backfill below. The trigger fills it when omitted.
-- Do not SET NOT NULL until existing rows are assigned.

-- ---------------------------------------------------------------- migrate existing favorites
do $$
declare
  rec record;
  area_name text;
  area uuid;
begin
  -- Migration runs as the table owner, so limit triggers allow the inserts.
  for rec in
    select f.id, f.user_id, f.city, f.state, f.lat, f.lon
      from public.favorites f
     where f.area_id is null
     order by f.user_id, f.created_at
  loop
    area_name := case
      when rec.city is not null and btrim(rec.city) <> '' and rec.state is not null then btrim(rec.city) || ', ' || rec.state
      when rec.city is not null and btrim(rec.city) <> '' then btrim(rec.city)
      when rec.state is not null then rec.state
      else 'My favorites'
    end;
    select id into area
      from public.saved_areas
     where user_id = rec.user_id and lower(btrim(name)) = lower(area_name)
     limit 1;
    if area is null then
      insert into public.saved_areas (user_id, name, city, state, lat, lon)
      values (
        rec.user_id,
        area_name,
        nullif(btrim(rec.city), ''),
        rec.state,
        rec.lat,
        rec.lon
      )
      returning id into area;
    else
      update public.saved_areas a
         set lat = coalesce(a.lat, rec.lat),
             lon = coalesce(a.lon, rec.lon),
             city = coalesce(a.city, nullif(btrim(rec.city), '')),
             state = coalesce(a.state, rec.state)
       where a.id = area;
    end if;
    update public.favorites set area_id = area where id = rec.id;
  end loop;
end $$;

alter table public.favorites alter column area_id set not null;

-- ---------------------------------------------------------------- master: list + toggle premium
-- Separate from tk_admin_list_accounts so concurrent Master Admin work can land cleanly.
create or replace function public.tk_admin_list_premium_accounts()
returns table (
  id uuid,
  email text,
  username text,
  display_name text,
  account_type text,
  premium boolean,
  premium_source text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.tk_is_master() then
    raise exception 'Forbidden: master account required' using errcode = '42501';
  end if;
  return query
    select p.id,
           u.email::text,
           p.username,
           p.display_name,
           p.account_type,
           p.premium,
           p.premium_source,
           p.created_at
      from public.profiles p
      left join auth.users u on u.id = p.id
     order by p.created_at desc, p.username;
end;
$$;
revoke all on function public.tk_admin_list_premium_accounts() from public, anon;
grant execute on function public.tk_admin_list_premium_accounts() to authenticated;

create or replace function public.tk_admin_set_premium(target_user_id uuid, new_premium boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.tk_is_master() then
    raise exception 'Forbidden: master account required' using errcode = '42501';
  end if;
  if target_user_id is null or new_premium is null then
    raise exception 'Choose an account and a premium value.' using errcode = '22023';
  end if;
  update public.profiles
     set premium = new_premium,
         premium_source = case when new_premium then 'master' else null end,
         premium_updated_at = now()
   where id = target_user_id;
  if not found then
    raise exception 'No profile found for that user.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', target_user_id,
    'premium', new_premium,
    'premium_source', case when new_premium then 'master' else null end
  );
end;
$$;
revoke all on function public.tk_admin_set_premium(uuid, boolean) from public, anon;
grant execute on function public.tk_admin_set_premium(uuid, boolean) to authenticated;
