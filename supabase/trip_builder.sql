-- TK Adventure Co.: trip builder.
-- Saved trips with ordered stops, and link-only sharing.
-- Apply after schema.sql, account_types.sql, event_planner.sql, and private_camp_spots.sql.
-- Safe to run more than once.
-- Do not apply from the app. The site owner applies this file after review.

-- ---------------------------------------------------------------- tables
create table if not exists public.trips (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  name           text not null,
  start_date     date,
  end_date       date,
  notes          text,
  share_enabled  boolean not null default false,
  share_token    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint trips_name_len check (char_length(name) between 1 and 80),
  constraint trips_notes_len check (notes is null or char_length(notes) <= 1000),
  constraint trips_dates check (start_date is null or end_date is null or end_date >= start_date),
  constraint trips_share_token_len check (share_token is null or char_length(share_token) between 24 and 80),
  constraint trips_share_token_key unique (share_token)
);

create index if not exists trips_user_idx on public.trips (user_id, updated_at desc);

create table if not exists public.trip_stops (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips (id) on delete cascade,
  position    integer not null default 0,
  place_id    text,
  source_key  text,
  name        text not null,
  category    text,
  lat         double precision not null,
  lon         double precision not null,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint trip_stops_name_len check (char_length(name) between 1 and 160),
  constraint trip_stops_place_id_len check (place_id is null or char_length(place_id) <= 200),
  constraint trip_stops_source_key_len check (source_key is null or char_length(source_key) <= 200),
  constraint trip_stops_category_len check (category is null or char_length(category) <= 60),
  constraint trip_stops_note_len check (note is null or char_length(note) <= 500),
  constraint trip_stops_position check (position >= 0 and position < 10000),
  constraint trip_stops_lat check (lat between -90 and 90),
  constraint trip_stops_lon check (lon between -180 and 180)
);

create index if not exists trip_stops_trip_idx on public.trip_stops (trip_id, position, created_at);

drop trigger if exists trips_set_updated_at on public.trips;
create trigger trips_set_updated_at
  before update on public.trips
  for each row execute function public.tk_set_updated_at();

drop trigger if exists trip_stops_set_updated_at on public.trip_stops;
create trigger trip_stops_set_updated_at
  before update on public.trip_stops
  for each row execute function public.tk_set_updated_at();

-- ---------------------------------------------------------------- write guards
create or replace function public.tk_trips_before_write()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
  v_limit integer;
begin
  if v_uid is null then
    if current_user not in ('authenticated', 'anon') then
      new.name := btrim(new.name);
      new.notes := nullif(btrim(coalesce(new.notes, '')), '');
      return new;
    end if;
    raise exception 'Sign in to save a trip.' using errcode = '28000';
  end if;

  if tg_op = 'INSERT' then
    new.user_id := v_uid;
    -- Sharing is turned on only through trip_enable_share().
    new.share_enabled := false;
    new.share_token := null;

    -- Plan limits: premium (profiles.premium, or master/club) can save 30 trips.
    -- Free signed-in accounts can save 1 trip. Viewing a shared trip does not count.
    -- If premium lapses, existing trips stay readable, shareable, and deletable,
    -- but new trips cannot be created beyond the free limit.
    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
    select count(*) into v_count from public.trips t where t.user_id = v_uid;
    if public.tk_caller_has_premium() then
      v_limit := 30;
    else
      v_limit := 1;
    end if;
    if v_count >= v_limit then
      if v_limit = 1 then
        raise exception 'Free accounts can save 1 trip. Upgrade to Premium to save up to 30 trips.' using errcode = 'P0001';
      end if;
      raise exception 'Premium accounts can save up to 30 trips. Delete a trip to save another.' using errcode = 'P0001';
    end if;
  else
    if old.user_id is distinct from v_uid then
      raise exception 'You can only change your own trips.' using errcode = '42501';
    end if;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    -- Clients cannot set the share token or sharing flag directly.
    -- The share RPCs run as the function owner, so they can change these columns.
    if current_user in ('authenticated', 'anon') then
      new.share_enabled := old.share_enabled;
      new.share_token := old.share_token;
    end if;
  end if;

  new.name := btrim(new.name);
  new.notes := nullif(btrim(coalesce(new.notes, '')), '');
  return new;
end;
$$;
revoke all on function public.tk_trips_before_write() from public, anon, authenticated;

drop trigger if exists trips_before_write on public.trips;
create trigger trips_before_write
  before insert or update on public.trips
  for each row execute function public.tk_trips_before_write();

create or replace function public.tk_trip_stops_before_write()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_owner uuid;
  v_count integer;
begin
  select t.user_id into v_owner from public.trips t where t.id = new.trip_id;

  if v_uid is not null then
    if v_owner is distinct from v_uid then
      raise exception 'You can only change stops on your own trips.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and old.trip_id is distinct from new.trip_id then
      raise exception 'A stop cannot be moved to another trip.' using errcode = '42501';
    end if;
  elsif current_user in ('authenticated', 'anon') then
    raise exception 'Sign in to save a trip.' using errcode = '28000';
  end if;

  if tg_op = 'INSERT' then
    select count(*) into v_count from public.trip_stops s where s.trip_id = new.trip_id;
    if v_count >= 50 then
      raise exception 'A trip can have up to 50 stops.' using errcode = '22023';
    end if;
    if new.position is null or new.position = 0 then
      select coalesce(max(s.position), 0) + 1 into new.position
        from public.trip_stops s where s.trip_id = new.trip_id;
    end if;
  else
    new.created_at := old.created_at;
  end if;

  new.name := btrim(new.name);
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  return new;
end;
$$;
revoke all on function public.tk_trip_stops_before_write() from public, anon, authenticated;

drop trigger if exists trip_stops_before_write on public.trip_stops;
create trigger trip_stops_before_write
  before insert or update on public.trip_stops
  for each row execute function public.tk_trip_stops_before_write();

-- ---------------------------------------------------------------- RLS
alter table public.trips enable row level security;
alter table public.trip_stops enable row level security;

drop policy if exists trips_select_own on public.trips;
drop policy if exists trips_insert_own on public.trips;
drop policy if exists trips_update_own on public.trips;
drop policy if exists trips_delete_own on public.trips;

create policy trips_select_own on public.trips
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy trips_insert_own on public.trips
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy trips_update_own on public.trips
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy trips_delete_own on public.trips
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists trip_stops_select_own on public.trip_stops;
drop policy if exists trip_stops_insert_own on public.trip_stops;
drop policy if exists trip_stops_update_own on public.trip_stops;
drop policy if exists trip_stops_delete_own on public.trip_stops;

create policy trip_stops_select_own on public.trip_stops
  for select to authenticated
  using (exists (
    select 1 from public.trips t
     where t.id = trip_stops.trip_id
       and t.user_id = (select auth.uid())
  ));

create policy trip_stops_insert_own on public.trip_stops
  for insert to authenticated
  with check (exists (
    select 1 from public.trips t
     where t.id = trip_stops.trip_id
       and t.user_id = (select auth.uid())
  ));

create policy trip_stops_update_own on public.trip_stops
  for update to authenticated
  using (exists (
    select 1 from public.trips t
     where t.id = trip_stops.trip_id
       and t.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.trips t
     where t.id = trip_stops.trip_id
       and t.user_id = (select auth.uid())
  ));

create policy trip_stops_delete_own on public.trip_stops
  for delete to authenticated
  using (exists (
    select 1 from public.trips t
     where t.id = trip_stops.trip_id
       and t.user_id = (select auth.uid())
  ));

revoke all privileges on table public.trips from public, anon, authenticated;
revoke all privileges on table public.trip_stops from public, anon, authenticated;
grant select, insert, update, delete on table public.trips to authenticated;
grant select, insert, update, delete on table public.trip_stops to authenticated;

comment on table public.trips is
  'Signed-in users'' saved trips. Visible only to the owner, except through trip_by_share_token() when sharing is on.';
comment on table public.trip_stops is
  'Ordered stops on a saved trip, with a snapshot of the place name, category, and coordinates.';

-- ---------------------------------------------------------------- sharing
create or replace function public.trip_enable_share(p_trip uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_token text;
begin
  if v_uid is null then
    raise exception 'Sign in to share a trip.' using errcode = '28000';
  end if;
  select t.share_token into v_token
    from public.trips t
   where t.id = p_trip and t.user_id = v_uid
   for update;
  if not found then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;
  if v_token is null then
    v_token := encode(extensions.gen_random_bytes(18), 'hex');
  end if;
  update public.trips
     set share_token = v_token,
         share_enabled = true
   where id = p_trip and user_id = v_uid;
  return v_token;
end;
$$;

create or replace function public.trip_disable_share(p_trip uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Sign in to change trip sharing.' using errcode = '28000';
  end if;
  update public.trips
     set share_enabled = false,
         share_token = null
   where id = p_trip and user_id = v_uid;
  if not found then
    raise exception 'Trip not found.' using errcode = 'P0002';
  end if;
  return true;
end;
$$;

create or replace function public.trip_by_share_token(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_trip public.trips%rowtype;
  v_stops jsonb;
begin
  if p_token is null or char_length(p_token) < 24 or char_length(p_token) > 80 then
    return null;
  end if;
  select * into v_trip
    from public.trips t
   where t.share_token = p_token
     and t.share_enabled;
  if not found then
    return null;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'position', s.position,
           'place_id', s.place_id,
           'source_key', s.source_key,
           'name', s.name,
           'category', s.category,
           'lat', s.lat,
           'lon', s.lon,
           'note', s.note
         ) order by s.position, s.created_at), '[]'::jsonb)
    into v_stops
    from public.trip_stops s
   where s.trip_id = v_trip.id;

  return jsonb_build_object(
    'id', v_trip.id,
    'name', v_trip.name,
    'start_date', v_trip.start_date,
    'end_date', v_trip.end_date,
    'notes', v_trip.notes,
    'stops', v_stops
  );
end;
$$;

revoke all on function public.trip_enable_share(uuid) from public, anon;
revoke all on function public.trip_disable_share(uuid) from public, anon;
revoke all on function public.trip_by_share_token(text) from public;
grant execute on function public.trip_enable_share(uuid) to authenticated;
grant execute on function public.trip_disable_share(uuid) to authenticated;
grant execute on function public.trip_by_share_token(text) to anon, authenticated;

-- ---------------------------------------------------------------- delete_my_account()
-- Copied from the current live definition, with one added step: delete the caller's trips.
-- Trip stops are removed by the trip_id cascade.
create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_club uuid;
  v_next uuid;
begin
  perform public.tk_account_delete_guard();

  for v_club in
    select m.club_id
      from public.club_members m
     where m.user_id = v_uid
       and m.role = 'president'
       and (
         select count(*) from public.club_members p
          where p.club_id = m.club_id and p.role = 'president'
       ) = 1
  loop
    select m.user_id into v_next
      from public.club_members m
     where m.club_id = v_club
       and m.user_id is distinct from v_uid
     order by case m.role when 'sponsor' then 0 else 1 end, m.created_at
     limit 1;
    if v_next is not null then
      update public.club_members
         set role = 'president'
       where club_id = v_club and user_id = v_next;
    end if;
  end loop;

  update public.trail_ratings set user_id = null where user_id = v_uid;
  update public.park_ratings set user_id = null where user_id = v_uid;
  update public.park_bathroom_ratings set user_id = null where user_id = v_uid;
  update public.place_suggestions
     set submitted_by = null,
         submitter_username = null
   where submitted_by = v_uid;

  -- RSVP rows are private and cascade from auth.users. Delete them first so
  -- rsvp_count triggers run while the event rows still exist.
  delete from public.club_event_rsvps where user_id = v_uid;

  -- Private camp spots belong only to this account.
  delete from public.private_camp_spots where user_id = v_uid;

  -- Saved trips and their stops belong only to this account.
  delete from public.trips where user_id = v_uid;

  delete from auth.users where id = v_uid;
  if not found then
    raise exception 'That account could not be deleted.' using errcode = 'P0002';
  end if;

  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
