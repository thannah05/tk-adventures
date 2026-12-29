-- TK Adventure Co.: off-road trail ratings, saved vehicles, and moderation.
-- Apply after schema.sql, account_types.sql, and master_admin.sql.
-- Safe to run more than once (idempotent).
-- Do not apply from the app. The site owner applies this file before merge.
--
-- * public.user_vehicles: a signed-in user can save more than one vehicle and its mods.
--   capability_tier / capability_score are computed here so a later job can normalize
--   ratings by vehicle class. Raw ratings stay unchanged.
-- * public.trail_ratings: one editable rating per user per trail. Vehicle details are
--   snapshotted onto the rating. Community averages use visible rows only.
-- * Rate limit: 30 rating writes per user per rolling 24 hours.
-- * Master can list, hide, unhide, and delete ratings.

-- ---------------------------------------------------------------- vehicles
create table if not exists public.user_vehicles (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nickname           text,
  year               integer not null,
  make               text not null,
  model              text not null,
  lift_height        text not null,
  tire_size          text not null,
  locker_front       boolean not null default false,
  locker_rear        boolean not null default false,
  skid_plates        boolean not null default false,
  winch              boolean not null default false,
  other_mods         text,
  capability_tier    text not null default 'stock',
  capability_score   integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint user_vehicles_year check (year between 1900 and 2100),
  constraint user_vehicles_make_len check (char_length(btrim(make)) between 1 and 60),
  constraint user_vehicles_model_len check (char_length(btrim(model)) between 1 and 60),
  constraint user_vehicles_nickname_len check (nickname is null or char_length(nickname) <= 60),
  constraint user_vehicles_lift_len check (char_length(btrim(lift_height)) between 1 and 40),
  constraint user_vehicles_tire_len check (char_length(btrim(tire_size)) between 1 and 40),
  constraint user_vehicles_other_len check (other_mods is null or char_length(other_mods) <= 300),
  constraint user_vehicles_tier check (capability_tier in ('stock', 'mild', 'moderate', 'built')),
  constraint user_vehicles_score check (capability_score between 0 and 100)
);

create index if not exists user_vehicles_user_idx
  on public.user_vehicles (user_id, created_at desc);

comment on table public.user_vehicles is
  'Saved vehicles for trail ratings. capability_tier and capability_score are a simple heuristic for a later vehicle-adjusted rating job.';

-- ---------------------------------------------------------------- ratings
create table if not exists public.trail_ratings (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null default auth.uid() references auth.users (id) on delete cascade,
  trail_key               text not null,
  trail_name              text not null,
  rating                  smallint not null,
  note                    text,
  driven_on               date not null,
  vehicle_id              uuid references public.user_vehicles (id) on delete set null,
  vehicle_year            integer not null,
  vehicle_make            text not null,
  vehicle_model           text not null,
  lift_height             text not null,
  tire_size               text not null,
  locker_front            boolean not null,
  locker_rear             boolean not null,
  skid_plates             boolean not null,
  winch                   boolean not null,
  other_mods              text,
  capability_tier         text not null,
  capability_score        integer not null,
  status                  text not null default 'visible',
  moderated_by            uuid references auth.users (id) on delete set null,
  moderated_at            timestamptz,
  moderation_note         text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint trail_ratings_user_trail unique (user_id, trail_key),
  constraint trail_ratings_key_len check (char_length(trail_key) between 1 and 180),
  constraint trail_ratings_name_len check (char_length(trail_name) between 1 and 180),
  constraint trail_ratings_rating check (rating between 1 and 10),
  constraint trail_ratings_note_len check (note is null or char_length(note) <= 280),
  constraint trail_ratings_driven check (driven_on <= (current_date + 1) and driven_on >= date '1990-01-01'),
  constraint trail_ratings_status check (status in ('visible', 'hidden')),
  constraint trail_ratings_tier check (capability_tier in ('stock', 'mild', 'moderate', 'built')),
  constraint trail_ratings_score check (capability_score between 0 and 100),
  constraint trail_ratings_mod_note_len check (moderation_note is null or char_length(moderation_note) <= 280)
);

create index if not exists trail_ratings_trail_visible_idx
  on public.trail_ratings (trail_key)
  where status = 'visible';
create index if not exists trail_ratings_user_updated_idx
  on public.trail_ratings (user_id, updated_at desc);
create index if not exists trail_ratings_status_idx
  on public.trail_ratings (status, updated_at desc);

comment on table public.trail_ratings is
  'Raw community trail ratings. One row per user per trail. Vehicle snapshot is stored so a later job can compute vehicle-adjusted averages without rewriting history.';

-- Future adjusted averages. Empty until a reviewer job fills it.
create table if not exists public.trail_rating_adjusted (
  trail_key          text not null,
  vehicle_class      text not null,
  adjusted_avg       numeric(4, 2) not null,
  rating_count       integer not null,
  computed_at        timestamptz not null default now(),
  primary key (trail_key, vehicle_class),
  constraint trail_rating_adjusted_class check (vehicle_class in ('stock', 'mild', 'moderate', 'built')),
  constraint trail_rating_adjusted_avg check (adjusted_avg between 1 and 10),
  constraint trail_rating_adjusted_count check (rating_count >= 0)
);

comment on table public.trail_rating_adjusted is
  'Reserved for a later job that normalizes raw trail_ratings by vehicle capability class. Not written by the current site.';

alter table public.trail_rating_adjusted enable row level security;
revoke all on table public.trail_rating_adjusted from public, anon, authenticated;
grant select on table public.trail_rating_adjusted to anon, authenticated;
grant all on table public.trail_rating_adjusted to service_role;
drop policy if exists trail_rating_adjusted_public_read on public.trail_rating_adjusted;
create policy trail_rating_adjusted_public_read on public.trail_rating_adjusted
  for select to anon, authenticated
  using (true);

-- ---------------------------------------------------------------- capability heuristic
create or replace function public.tk_vehicle_capability(
  p_lift text,
  p_tire text,
  p_locker_front boolean,
  p_locker_rear boolean,
  p_skids boolean,
  p_winch boolean
)
returns table (tier text, score integer)
language plpgsql
immutable
set search_path = ''
as $$
declare
  lift_in numeric := 0;
  tire_in numeric := 0;
  pts integer := 0;
  m text;
begin
  m := substring(coalesce(p_lift, '') from '([0-9]+(?:\.[0-9]+)?)');
  if m is not null then lift_in := m::numeric; end if;
  -- Prefer a leading tire diameter such as 35 in 35x12.50R17.
  m := substring(coalesce(p_tire, '') from '([0-9]{2}(?:\.[0-9]+)?)');
  if m is not null then tire_in := m::numeric; end if;

  if lift_in >= 1 then pts := pts + 10; end if;
  if lift_in >= 2.5 then pts := pts + 10; end if;
  if lift_in >= 4 then pts := pts + 10; end if;
  if tire_in >= 33 then pts := pts + 10; end if;
  if tire_in >= 35 then pts := pts + 10; end if;
  if tire_in >= 37 then pts := pts + 10; end if;
  if p_locker_front then pts := pts + 10; end if;
  if p_locker_rear then pts := pts + 10; end if;
  if p_skids then pts := pts + 5; end if;
  if p_winch then pts := pts + 5; end if;
  if pts > 100 then pts := 100; end if;

  tier := case
    when pts >= 70 then 'built'
    when pts >= 40 then 'moderate'
    when pts >= 15 then 'mild'
    else 'stock'
  end;
  score := pts;
  return next;
end;
$$;

revoke all on function public.tk_vehicle_capability(text, text, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.tk_vehicle_capability(text, text, boolean, boolean, boolean, boolean) to authenticated, service_role;

create or replace function public.user_vehicles_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cap record;
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if v_uid is null then
      raise exception 'Sign in to save a vehicle' using errcode = '42501';
    end if;
    new.user_id := v_uid;
  else
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;
  new.make := btrim(new.make);
  new.model := btrim(new.model);
  new.lift_height := btrim(new.lift_height);
  new.tire_size := btrim(new.tire_size);
  new.nickname := nullif(btrim(coalesce(new.nickname, '')), '');
  new.other_mods := nullif(btrim(coalesce(new.other_mods, '')), '');
  new.updated_at := now();
  select * into cap from public.tk_vehicle_capability(
    new.lift_height, new.tire_size, new.locker_front, new.locker_rear, new.skid_plates, new.winch
  );
  new.capability_tier := cap.tier;
  new.capability_score := cap.score;
  return new;
end;
$$;

drop trigger if exists user_vehicles_before_write on public.user_vehicles;
create trigger user_vehicles_before_write
  before insert or update on public.user_vehicles
  for each row execute function public.user_vehicles_before_write();

create or replace function public.trail_ratings_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
  veh public.user_vehicles%rowtype;
  cap record;
begin
  new.trail_key := btrim(new.trail_key);
  new.trail_name := btrim(new.trail_name);
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.updated_at := now();

  if tg_op = 'INSERT' then
    if v_uid is null then
      raise exception 'Sign in to rate a trail' using errcode = '42501';
    end if;
    new.user_id := v_uid;
    new.status := 'visible';
    new.moderated_by := null;
    new.moderated_at := null;
    new.moderation_note := null;

    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 77));
    select count(*) into v_count
      from public.trail_ratings r
     where r.user_id = v_uid
       and r.updated_at > (now() - interval '24 hours');
    if v_count >= 30 then
      raise exception 'You can save 30 trail ratings per day. Try again tomorrow.' using errcode = 'P0001';
    end if;
  else
    new.user_id := old.user_id;
    new.trail_key := old.trail_key;
    new.created_at := old.created_at;
    -- When a saved vehicle is deleted, the foreign key detaches it. Keep the stored snapshot.
    if new.vehicle_id is null and old.vehicle_id is not null
       and not exists (select 1 from public.user_vehicles v where v.id = old.vehicle_id) then
      new := old;
      new.vehicle_id := null;
      return new;
    end if;
    if new.moderated_by is null and old.moderated_by is not null
       and auth.uid() is null
       and new.rating is not distinct from old.rating
       and new.vehicle_id is not distinct from old.vehicle_id then
      -- Preserve the rating snapshot when a deleted moderator is detached.
      new := old;
      new.moderated_by := null;
      return new;
    end if;
    if (select public.tk_is_master()) and new.rating is not distinct from old.rating
       and new.vehicle_id is not distinct from old.vehicle_id then
      -- Master hide/unhide keeps the stored vehicle snapshot even if the vehicle was later deleted.
      new.status := coalesce(new.status, old.status);
      return new;
    end if;
    if not (select public.tk_is_master()) then
      new.status := old.status;
      new.moderated_by := old.moderated_by;
      new.moderated_at := old.moderated_at;
      new.moderation_note := old.moderation_note;
      perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 77));
      select count(*) into v_count
        from public.trail_ratings r
       where r.user_id = v_uid
         and r.updated_at > (now() - interval '24 hours')
         and r.id is distinct from old.id;
      if v_count >= 30 then
        raise exception 'You can save 30 trail ratings per day. Try again tomorrow.' using errcode = 'P0001';
      end if;
    end if;
  end if;

  if new.vehicle_id is null then
    raise exception 'Choose a saved vehicle before rating a trail.' using errcode = 'P0001';
  end if;
  select * into veh from public.user_vehicles v where v.id = new.vehicle_id;
  if not found or veh.user_id is distinct from new.user_id then
    raise exception 'Choose one of your saved vehicles.' using errcode = '42501';
  end if;

  -- Snapshot the vehicle as it is at rating time.
  new.vehicle_year := veh.year;
  new.vehicle_make := veh.make;
  new.vehicle_model := veh.model;
  new.lift_height := veh.lift_height;
  new.tire_size := veh.tire_size;
  new.locker_front := veh.locker_front;
  new.locker_rear := veh.locker_rear;
  new.skid_plates := veh.skid_plates;
  new.winch := veh.winch;
  new.other_mods := veh.other_mods;
  select * into cap from public.tk_vehicle_capability(
    veh.lift_height, veh.tire_size, veh.locker_front, veh.locker_rear, veh.skid_plates, veh.winch
  );
  new.capability_tier := cap.tier;
  new.capability_score := cap.score;
  return new;
end;
$$;

drop trigger if exists trail_ratings_before_write on public.trail_ratings;
create trigger trail_ratings_before_write
  before insert or update on public.trail_ratings
  for each row execute function public.trail_ratings_before_write();

-- ---------------------------------------------------------------- RLS
alter table public.user_vehicles enable row level security;
alter table public.trail_ratings enable row level security;

revoke all on table public.user_vehicles from public, anon, authenticated;
grant select, insert, update, delete on table public.user_vehicles to authenticated;
grant all on table public.user_vehicles to service_role;

revoke all on table public.trail_ratings from public, anon, authenticated;
grant select, insert, update, delete on table public.trail_ratings to authenticated;
grant all on table public.trail_ratings to service_role;

drop policy if exists user_vehicles_select_own on public.user_vehicles;
create policy user_vehicles_select_own on public.user_vehicles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));

drop policy if exists user_vehicles_insert_own on public.user_vehicles;
create policy user_vehicles_insert_own on public.user_vehicles
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists user_vehicles_update_own on public.user_vehicles;
create policy user_vehicles_update_own on public.user_vehicles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists user_vehicles_delete_own on public.user_vehicles;
create policy user_vehicles_delete_own on public.user_vehicles
  for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists trail_ratings_select_own_or_master on public.trail_ratings;
create policy trail_ratings_select_own_or_master on public.trail_ratings
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));

drop policy if exists trail_ratings_insert_own on public.trail_ratings;
create policy trail_ratings_insert_own on public.trail_ratings
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'visible');

drop policy if exists trail_ratings_update_own_or_master on public.trail_ratings;
create policy trail_ratings_update_own_or_master on public.trail_ratings
  for update to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()))
  with check (user_id = (select auth.uid()) or (select public.tk_is_master()));

drop policy if exists trail_ratings_delete_own_or_master on public.trail_ratings;
create policy trail_ratings_delete_own_or_master on public.trail_ratings
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));

-- Public aggregate. Does not expose notes, users, or vehicle details.
create or replace function public.trail_rating_stats(p_keys text[])
returns table (trail_key text, avg_rating numeric, rating_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.trail_key,
         round(avg(r.rating)::numeric, 1) as avg_rating,
         count(*)::integer as rating_count
    from public.trail_ratings r
   where r.status = 'visible'
     and r.trail_key = any (p_keys)
   group by r.trail_key;
$$;

revoke all on function public.trail_rating_stats(text[]) from public;
grant execute on function public.trail_rating_stats(text[]) to anon, authenticated, service_role;

create or replace function public.tk_admin_list_trail_ratings()
returns table (
  id uuid,
  user_id uuid,
  trail_key text,
  trail_name text,
  rating smallint,
  note text,
  driven_on date,
  vehicle_year integer,
  vehicle_make text,
  vehicle_model text,
  capability_tier text,
  status text,
  moderation_note text,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.tk_is_master()) then
    raise exception 'Only the master account can review trail ratings.' using errcode = '42501';
  end if;
  return query
    select r.id, r.user_id, r.trail_key, r.trail_name, r.rating, r.note, r.driven_on,
           r.vehicle_year, r.vehicle_make, r.vehicle_model, r.capability_tier,
           r.status, r.moderation_note, r.updated_at
      from public.trail_ratings r
     order by r.updated_at desc
     limit 200;
end;
$$;

revoke all on function public.tk_admin_list_trail_ratings() from public, anon;
grant execute on function public.tk_admin_list_trail_ratings() to authenticated, service_role;

create or replace function public.tk_admin_set_trail_rating_status(
  p_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select public.tk_is_master()) then
    raise exception 'Only the master account can moderate trail ratings.' using errcode = '42501';
  end if;
  if p_status not in ('visible', 'hidden') then
    raise exception 'Status must be visible or hidden.' using errcode = '22023';
  end if;
  update public.trail_ratings
     set status = p_status,
         moderation_note = nullif(btrim(coalesce(p_note, '')), ''),
         moderated_by = (select auth.uid()),
         moderated_at = now(),
         updated_at = now()
   where id = p_id;
  if not found then
    raise exception 'That rating was not found.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', p_id, 'status', p_status);
end;
$$;

revoke all on function public.tk_admin_set_trail_rating_status(uuid, text, text) from public, anon;
grant execute on function public.tk_admin_set_trail_rating_status(uuid, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------- park ratings
-- Overall park score. Vehicle is optional. Any signed-in user may write their own row.
create table if not exists public.park_ratings (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  park_key           text not null,
  park_name          text not null,
  rating             smallint not null,
  note               text,
  visited_on         date,
  vehicle_id         uuid references public.user_vehicles (id) on delete set null,
  status             text not null default 'visible',
  moderated_by       uuid references auth.users (id) on delete set null,
  moderated_at       timestamptz,
  moderation_note    text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint park_ratings_user_park unique (user_id, park_key),
  constraint park_ratings_key_len check (char_length(park_key) between 1 and 180),
  constraint park_ratings_name_len check (char_length(park_name) between 1 and 180),
  constraint park_ratings_rating check (rating between 1 and 10),
  constraint park_ratings_note_len check (note is null or char_length(note) <= 280),
  constraint park_ratings_visited check (visited_on is null or (visited_on <= (current_date + 1) and visited_on >= date '1990-01-01')),
  constraint park_ratings_status check (status in ('visible', 'hidden')),
  constraint park_ratings_mod_note_len check (moderation_note is null or char_length(moderation_note) <= 280)
);

create index if not exists park_ratings_park_visible_idx
  on public.park_ratings (park_key) where status = 'visible';
create index if not exists park_ratings_user_updated_idx
  on public.park_ratings (user_id, updated_at desc);

comment on table public.park_ratings is
  'Overall 1-10 community ratings for OHV / off-road parks. One editable row per user per park. Vehicle is optional.';

-- Bathroom / restroom rating. rating is null when the user marks N/A / no facilities.
create table if not exists public.park_bathroom_ratings (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  park_key           text not null,
  park_name          text not null,
  rating             smallint,
  no_facilities      boolean not null default false,
  note               text,
  status             text not null default 'visible',
  moderated_by       uuid references auth.users (id) on delete set null,
  moderated_at       timestamptz,
  moderation_note    text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint park_bathroom_user_park unique (user_id, park_key),
  constraint park_bathroom_key_len check (char_length(park_key) between 1 and 180),
  constraint park_bathroom_name_len check (char_length(park_name) between 1 and 180),
  constraint park_bathroom_rating check (
    (no_facilities and rating is null) or
    (not no_facilities and rating between 1 and 10)
  ),
  constraint park_bathroom_note_len check (note is null or char_length(note) <= 280),
  constraint park_bathroom_status check (status in ('visible', 'hidden')),
  constraint park_bathroom_mod_note_len check (moderation_note is null or char_length(moderation_note) <= 280)
);

create index if not exists park_bathroom_park_visible_idx
  on public.park_bathroom_ratings (park_key) where status = 'visible';
create index if not exists park_bathroom_user_updated_idx
  on public.park_bathroom_ratings (user_id, updated_at desc);

comment on table public.park_bathroom_ratings is
  'Park restroom ratings. One row per user per park. no_facilities means N/A and is excluded from the displayed average.';

create or replace function public.tk_rating_write_count(p_uid uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select (
    (select count(*) from public.trail_ratings r where r.user_id = p_uid and r.updated_at > now() - interval '24 hours')
    + (select count(*) from public.park_ratings r where r.user_id = p_uid and r.updated_at > now() - interval '24 hours')
    + (select count(*) from public.park_bathroom_ratings r where r.user_id = p_uid and r.updated_at > now() - interval '24 hours')
  )::integer;
$$;
revoke all on function public.tk_rating_write_count(uuid) from public, anon, authenticated;
-- The security-invoker park triggers call this helper. It remains subject to the caller's RLS.
grant execute on function public.tk_rating_write_count(uuid) to authenticated, service_role;

create or replace function public.park_ratings_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  new.park_key := btrim(new.park_key);
  new.park_name := btrim(new.park_name);
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if v_uid is null then
      raise exception 'Sign in to rate a park' using errcode = '42501';
    end if;
    new.user_id := v_uid;
    new.status := 'visible';
    new.moderated_by := null;
    new.moderated_at := null;
    new.moderation_note := null;
    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 78));
    if public.tk_rating_write_count(v_uid) >= 30 then
      raise exception 'You can save 30 ratings per day. Try again tomorrow.' using errcode = 'P0001';
    end if;
  else
    new.user_id := old.user_id;
    new.park_key := old.park_key;
    new.created_at := old.created_at;
    if (select public.tk_is_master()) and new.rating is not distinct from old.rating then
      return new;
    end if;
    if not (select public.tk_is_master()) then
      new.status := old.status;
      new.moderated_by := old.moderated_by;
      new.moderated_at := old.moderated_at;
      new.moderation_note := old.moderation_note;
    end if;
  end if;
  if new.vehicle_id is not null and not exists (
    select 1 from public.user_vehicles v
     where v.id = new.vehicle_id and v.user_id = new.user_id
  ) then
    raise exception 'Choose one of your saved vehicles, or leave vehicle blank.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists park_ratings_before_write on public.park_ratings;
create trigger park_ratings_before_write
  before insert or update on public.park_ratings
  for each row execute function public.park_ratings_before_write();

create or replace function public.park_bathroom_ratings_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  new.park_key := btrim(new.park_key);
  new.park_name := btrim(new.park_name);
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.updated_at := now();
  if new.no_facilities then
    new.rating := null;
  end if;
  if tg_op = 'INSERT' then
    if v_uid is null then
      raise exception 'Sign in to rate park restrooms' using errcode = '42501';
    end if;
    new.user_id := v_uid;
    new.status := 'visible';
    new.moderated_by := null;
    new.moderated_at := null;
    new.moderation_note := null;
    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 79));
    if public.tk_rating_write_count(v_uid) >= 30 then
      raise exception 'You can save 30 ratings per day. Try again tomorrow.' using errcode = 'P0001';
    end if;
  else
    new.user_id := old.user_id;
    new.park_key := old.park_key;
    new.created_at := old.created_at;
    if not (select public.tk_is_master()) then
      new.status := old.status;
      new.moderated_by := old.moderated_by;
      new.moderated_at := old.moderated_at;
      new.moderation_note := old.moderation_note;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists park_bathroom_ratings_before_write on public.park_bathroom_ratings;
create trigger park_bathroom_ratings_before_write
  before insert or update on public.park_bathroom_ratings
  for each row execute function public.park_bathroom_ratings_before_write();

alter table public.park_ratings enable row level security;
alter table public.park_bathroom_ratings enable row level security;

revoke all on table public.park_ratings from public, anon, authenticated;
grant select, insert, update, delete on table public.park_ratings to authenticated;
grant all on table public.park_ratings to service_role;

revoke all on table public.park_bathroom_ratings from public, anon, authenticated;
grant select, insert, update, delete on table public.park_bathroom_ratings to authenticated;
grant all on table public.park_bathroom_ratings to service_role;

drop policy if exists park_ratings_select_own_or_master on public.park_ratings;
create policy park_ratings_select_own_or_master on public.park_ratings
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));
drop policy if exists park_ratings_insert_own on public.park_ratings;
create policy park_ratings_insert_own on public.park_ratings
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'visible');
drop policy if exists park_ratings_update_own_or_master on public.park_ratings;
create policy park_ratings_update_own_or_master on public.park_ratings
  for update to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()))
  with check (user_id = (select auth.uid()) or (select public.tk_is_master()));
drop policy if exists park_ratings_delete_own_or_master on public.park_ratings;
create policy park_ratings_delete_own_or_master on public.park_ratings
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));

drop policy if exists park_bathroom_select_own_or_master on public.park_bathroom_ratings;
create policy park_bathroom_select_own_or_master on public.park_bathroom_ratings
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));
drop policy if exists park_bathroom_insert_own on public.park_bathroom_ratings;
create policy park_bathroom_insert_own on public.park_bathroom_ratings
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'visible');
drop policy if exists park_bathroom_update_own_or_master on public.park_bathroom_ratings;
create policy park_bathroom_update_own_or_master on public.park_bathroom_ratings
  for update to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()))
  with check (user_id = (select auth.uid()) or (select public.tk_is_master()));
drop policy if exists park_bathroom_delete_own_or_master on public.park_bathroom_ratings;
create policy park_bathroom_delete_own_or_master on public.park_bathroom_ratings
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));

create or replace function public.park_rating_stats(p_keys text[])
returns table (park_key text, avg_rating numeric, rating_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.park_key,
         round(avg(r.rating)::numeric, 1) as avg_rating,
         count(*)::integer as rating_count
    from public.park_ratings r
   where r.status = 'visible'
     and r.park_key = any (p_keys)
   group by r.park_key;
$$;
revoke all on function public.park_rating_stats(text[]) from public;
grant execute on function public.park_rating_stats(text[]) to anon, authenticated, service_role;

-- Average uses only numeric restroom scores. N/A rows are counted separately and do not create a badge by themselves.
create or replace function public.park_bathroom_stats(p_keys text[])
returns table (park_key text, avg_rating numeric, rating_count integer, na_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.park_key,
         round(avg(r.rating) filter (where r.rating is not null)::numeric, 1) as avg_rating,
         count(*) filter (where r.rating is not null)::integer as rating_count,
         count(*) filter (where r.no_facilities)::integer as na_count
    from public.park_bathroom_ratings r
   where r.status = 'visible'
     and r.park_key = any (p_keys)
   group by r.park_key;
$$;
revoke all on function public.park_bathroom_stats(text[]) from public;
grant execute on function public.park_bathroom_stats(text[]) to anon, authenticated, service_role;
