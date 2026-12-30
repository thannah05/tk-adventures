-- TK Adventure Co.: self-serve account deletion.
-- Apply in the Supabase SQL editor (or psql) after schema.sql, account_types.sql,
-- saved_areas.sql, clubs.sql, club_pages.sql, custom_places.sql, place_suggestions.sql,
-- trail_ratings.sql, and gpx_limits.sql. Safe to run more than once.
-- Do not apply from the app. The site owner applies this file after review.
--
-- public.tk_account_delete_guard() checks that the signed-in user may delete
-- their account. public.delete_my_account() then deletes only that user (auth.uid()).
-- Avatar files are removed by the site through the Storage API first. This file
-- never deletes storage.objects rows: live Supabase blocks that with
-- storage.protect_objects_delete. Leftover avatar rows do not block deletion,
-- and users who never uploaded an avatar can still delete their account.
-- Private account data is removed. Trail, park, and restroom ratings and suggested
-- pins stay, with the user reference and submitter username cleared.
-- Vehicle snapshots on ratings stay: they store year/make/model/mods, not a name,
-- email, username, or vehicle nickname.

-- ---------------------------------------------------------------- keep ratings / suggestions after the user is gone
alter table public.trail_ratings alter column user_id drop not null;
alter table public.park_ratings alter column user_id drop not null;
alter table public.park_bathroom_ratings alter column user_id drop not null;
alter table public.place_suggestions alter column submitted_by drop not null;

do $$
declare
  rec record;
begin
  for rec in
    select c.conname, n.nspname, t.relname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      join pg_attribute a on a.attrelid = t.oid and a.attnum = any (c.conkey)
     where c.contype = 'f'
       and n.nspname = 'public'
       and (
         (t.relname = 'trail_ratings' and a.attname = 'user_id')
         or (t.relname = 'park_ratings' and a.attname = 'user_id')
         or (t.relname = 'park_bathroom_ratings' and a.attname = 'user_id')
         or (t.relname = 'place_suggestions' and a.attname = 'submitted_by')
       )
  loop
    execute format('alter table %I.%I drop constraint %I', rec.nspname, rec.relname, rec.conname);
  end loop;
end $$;

alter table public.trail_ratings
  add constraint trail_ratings_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete set null;
alter table public.park_ratings
  add constraint park_ratings_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete set null;
alter table public.park_bathroom_ratings
  add constraint park_bathroom_ratings_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete set null;
alter table public.place_suggestions
  add constraint place_suggestions_submitted_by_fkey
  foreign key (submitted_by) references auth.users (id) on delete set null;

-- ---------------------------------------------------------------- triggers must allow anonymizing updates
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
    -- Account deletion clears the user link and keeps the stored rating snapshot.
    if old.user_id is not null and new.user_id is null then
      new := old;
      new.user_id := null;
      return new;
    end if;
    new.user_id := old.user_id;
    new.trail_key := old.trail_key;
    new.created_at := old.created_at;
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
      new := old;
      new.moderated_by := null;
      return new;
    end if;
    if (select public.tk_is_master()) and new.rating is not distinct from old.rating
       and new.vehicle_id is not distinct from old.vehicle_id then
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
    if old.user_id is not null and new.user_id is null then
      new := old;
      new.user_id := null;
      return new;
    end if;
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
    if old.user_id is not null and new.user_id is null then
      new := old;
      new.user_id := null;
      return new;
    end if;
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

create or replace function public.place_suggestions_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pending integer;
  v_day integer;
  v_username text;
begin
  new.cell_x := floor(new.lon / 0.25);
  new.cell_y := floor(new.lat / 0.25);
  new.updated_at := now();
  new.name := btrim(new.name);
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.url := nullif(btrim(coalesce(new.url, '')), '');
  new.review_note := nullif(btrim(coalesce(new.review_note, '')), '');

  if tg_op = 'INSERT' then
    if v_uid is null then
      raise exception 'Sign in to suggest a pin' using errcode = '42501';
    end if;
    new.submitted_by := v_uid;
    new.status := 'pending';
    new.review_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.published_place_id := null;

    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 42));

    select count(*) into v_pending
      from public.place_suggestions s
     where s.submitted_by = v_uid
       and s.status = 'pending';
    if v_pending >= 5 then
      raise exception 'You already have 5 pin suggestions waiting for review.' using errcode = 'P0001';
    end if;

    select count(*) into v_day
      from public.place_suggestions s
     where s.submitted_by = v_uid
       and s.created_at > (now() - interval '24 hours');
    if v_day >= 8 then
      raise exception 'You can send 8 pin suggestions per day. Try again tomorrow.' using errcode = 'P0001';
    end if;

    select p.username into v_username
      from public.profiles p
     where p.id = v_uid;
    new.submitter_username := nullif(btrim(coalesce(v_username, '')), '');
  elsif tg_op = 'UPDATE' then
    if old.submitted_by is not null and new.submitted_by is null then
      new := old;
      new.submitted_by := null;
      new.submitter_username := null;
      return new;
    end if;
    new.submitted_by := old.submitted_by;
    new.submitter_username := old.submitter_username;
    new.created_at := old.created_at;
    if not (select public.tk_is_master()) then
      raise exception 'Only the master account can review pin suggestions.' using errcode = '42501';
    end if;
    if old.status is distinct from 'pending' and new.status is distinct from old.status then
      raise exception 'That suggestion has already been reviewed.' using errcode = 'P0001';
    end if;
    if new.status in ('approved', 'rejected') and new.reviewed_at is null then
      new.reviewed_by := v_uid;
      new.reviewed_at := now();
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------- guard: last master cannot delete
create or replace function public.tk_account_delete_guard()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_masters integer;
begin
  if v_uid is null then
    raise exception 'Sign in to delete your account.' using errcode = '28000';
  end if;

  if exists (
    select 1 from public.profiles p
     where p.id = v_uid and p.account_type = 'master'
  ) then
    select count(*) into v_masters
      from public.profiles p
     where p.account_type = 'master';
    if v_masters <= 1 then
      raise exception 'The last master account cannot be deleted from the site.' using errcode = '42501';
    end if;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.tk_account_delete_guard() from public, anon;
grant execute on function public.tk_account_delete_guard() to authenticated;

-- ---------------------------------------------------------------- delete the signed-in account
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

  -- If this user is a club's only president, promote another member when one exists.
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

  -- Keep community content, remove the account link.
  update public.trail_ratings set user_id = null where user_id = v_uid;
  update public.park_ratings set user_id = null where user_id = v_uid;
  update public.park_bathroom_ratings set user_id = null where user_id = v_uid;
  update public.place_suggestions
     set submitted_by = null,
         submitter_username = null
   where submitted_by = v_uid;

  -- Avatar files are removed by the browser through the Storage API before this
  -- function runs. Do not delete storage.objects here. Remaining avatar rows, or
  -- users who never uploaded an avatar, must not block account deletion.

  -- Private rows cascade from auth.users: profile, rig, preferences, itineraries,
  -- favorites, saved areas, vehicles, club memberships, notifications, GPX usage.
  -- Clubs, published events, and master-curated custom places stay; created_by is cleared.
  delete from auth.users where id = v_uid;
  if not found then
    raise exception 'That account could not be deleted.' using errcode = 'P0002';
  end if;

  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

comment on function public.delete_my_account() is
  'Deletes the signed-in account and private data. Ratings and suggested pins stay with the user reference cleared.';
