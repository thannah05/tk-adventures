-- TK Adventure Co.: club & group event planner.
-- Extends public.club_activities (does not create a parallel events table).
-- Apply after schema.sql, clubs.sql, club_pages.sql, account_types.sql,
-- club_events_v2.sql, master_admin.sql, trail_ratings.sql, and delete_account.sql.
-- Safe to run more than once (idempotent).
-- Do not apply from the app. The site owner applies this file after review.
--
-- What this adds:
--  * Planner fields on club_activities (place, capacity, rig needs, radio plan, visibility).
--  * club_id may be null for a signed-in user's private group event (invite / link only).
--  * public.club_event_rsvps: join / leave. Private RSVP rows cascade when the user is deleted.
--  * public.club_event_share_tokens: private-link secrets, readable only by the host / officers.
--  * Published public events of active clubs stay visible to signed-out visitors.
--  * Club-only and private events stay off the public map.
--  * delete_my_account() still works: RSVPs cascade; hosted events keep going with created_by cleared.

-- ---------------------------------------------------------------- planner columns on club_activities
alter table public.club_activities alter column club_id drop not null;

alter table public.club_activities add column if not exists visibility         text not null default 'public';
alter table public.club_activities add column if not exists capacity           integer;
alter table public.club_activities add column if not exists nearest_town       text;
alter table public.club_activities add column if not exists place_kind         text;
alter table public.club_activities add column if not exists place_name         text;
alter table public.club_activities add column if not exists meet_lat           double precision;
alter table public.club_activities add column if not exists meet_lon           double precision;
alter table public.club_activities add column if not exists meet_place_key     text;
alter table public.club_activities add column if not exists min_tire_size      text;
alter table public.club_activities add column if not exists require_lockers    boolean not null default false;
alter table public.club_activities add column if not exists require_winch      boolean not null default false;
alter table public.club_activities add column if not exists trail_rating       integer;
alter table public.club_activities add column if not exists gmrs_channel       text;
alter table public.club_activities add column if not exists gmrs_privacy       text;
alter table public.club_activities add column if not exists ham_frequency      text;
alter table public.club_activities add column if not exists ham_repeater       text;
alter table public.club_activities add column if not exists rsvp_count         integer not null default 0;

-- Existing published rows stay public so the current map overlay keeps working.
update public.club_activities
   set visibility = 'public'
 where visibility is null or visibility = '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'club_activities_visibility' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_visibility
      check (visibility in ('public', 'club', 'private'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_capacity' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_capacity
      check (capacity is null or (capacity between 1 and 500));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_nearest_town_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_nearest_town_len
      check (nearest_town is null or char_length(nearest_town) <= 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_place_kind' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_place_kind
      check (place_kind is null or place_kind in (
        'ohv_park', 'ohv_trail', 'boh', 'hidden_falls', 'campground',
        'outdoor', 'custom', 'geocode', 'map_pin'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_place_name_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_place_name_len
      check (place_name is null or char_length(place_name) <= 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_meet_lat' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_meet_lat
      check (meet_lat is null or (meet_lat between -90 and 90));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_meet_lon' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_meet_lon
      check (meet_lon is null or (meet_lon between -180 and 180));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_meet_place_key_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_meet_place_key_len
      check (meet_place_key is null or char_length(meet_place_key) <= 160);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_min_tire_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_min_tire_len
      check (min_tire_size is null or char_length(min_tire_size) <= 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_trail_rating' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_trail_rating
      check (trail_rating is null or (trail_rating between 1 and 10));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_gmrs_channel_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_gmrs_channel_len
      check (gmrs_channel is null or char_length(gmrs_channel) <= 20);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_gmrs_privacy_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_gmrs_privacy_len
      check (gmrs_privacy is null or char_length(gmrs_privacy) <= 20);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_ham_frequency_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_ham_frequency_len
      check (ham_frequency is null or char_length(ham_frequency) <= 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_ham_repeater_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_ham_repeater_len
      check (ham_repeater is null or char_length(ham_repeater) <= 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_rsvp_count' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_rsvp_count
      check (rsvp_count >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_group_private' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_group_private
      check (club_id is not null or visibility = 'private');
  end if;
end;
$$;

create index if not exists club_activities_visibility_idx
  on public.club_activities (visibility, status, event_date);

-- ---------------------------------------------------------------- RSVPs
create table if not exists public.club_event_rsvps (
  event_id         uuid not null references public.club_activities (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  vehicle_id       uuid references public.user_vehicles (id) on delete set null,
  vehicle_label    text,
  created_at       timestamptz not null default now(),
  primary key (event_id, user_id),
  constraint club_event_rsvps_vehicle_label_len
    check (vehicle_label is null or char_length(vehicle_label) <= 120)
);
create index if not exists club_event_rsvps_user_idx
  on public.club_event_rsvps (user_id, created_at desc);

comment on table public.club_event_rsvps is
  'Join / leave rows for club and private group events. Deleted with the user or the event.';

-- ---------------------------------------------------------------- private share tokens (never granted to anon)
create table if not exists public.club_event_share_tokens (
  event_id    uuid primary key references public.club_activities (id) on delete cascade,
  token       text not null unique,
  created_at  timestamptz not null default now(),
  constraint club_event_share_tokens_token_len check (char_length(token) between 16 and 80)
);

comment on table public.club_event_share_tokens is
  'Invite tokens for private events. Not selectable by anon. Lookup goes through event_by_share_token().';

-- ---------------------------------------------------------------- helpers
create or replace function public.tk_is_event_host(p_event uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.club_activities e
     where e.id = p_event
       and e.created_by = (select auth.uid())
  );
$$;

create or replace function public.tk_can_manage_event(p_event uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.club_activities e
     where e.id = p_event
       and (
         (select public.tk_is_master())
         or e.created_by = (select auth.uid())
         or (e.club_id is not null and public.tk_is_club_officer(e.club_id))
       )
  );
$$;

create or replace function public.tk_can_see_event(p_event uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.club_activities%rowtype;
  v_uid uuid := (select auth.uid());
  v_club_status text;
begin
  select * into e from public.club_activities where id = p_event;
  if not found then
    return false;
  end if;

  if v_uid is not null and (select public.tk_is_master()) then
    return true;
  end if;
  if v_uid is not null and e.created_by = v_uid then
    return true;
  end if;
  if v_uid is not null and e.club_id is not null and public.tk_is_club_officer(e.club_id) then
    return true;
  end if;
  if v_uid is not null and exists (
    select 1 from public.club_event_rsvps r
     where r.event_id = e.id and r.user_id = v_uid
  ) then
    return true;
  end if;

  if e.status is distinct from 'published' then
    return false;
  end if;

  if e.club_id is not null then
    select c.status into v_club_status from public.clubs c where c.id = e.club_id;
  end if;

  if e.visibility = 'public' and e.status = 'published' then
    if e.club_id is null then
      return false;
    end if;
    if v_club_status = 'active' then
      return true;
    end if;
    return v_uid is not null and public.tk_is_club_member(e.club_id);
  end if;

  if e.visibility = 'club' and e.status = 'published' and e.club_id is not null then
    return v_uid is not null and public.tk_is_club_member(e.club_id);
  end if;

  return false;
end;
$$;

revoke all on function public.tk_is_event_host(uuid), public.tk_can_manage_event(uuid), public.tk_can_see_event(uuid)
  from public, anon;
grant execute on function public.tk_is_event_host(uuid), public.tk_can_manage_event(uuid), public.tk_can_see_event(uuid)
  to authenticated, service_role;
grant execute on function public.tk_can_see_event(uuid) to anon;

-- ---------------------------------------------------------------- share token + RSVP count
create or replace function public.tk_event_ensure_share_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visibility = 'private' then
    insert into public.club_event_share_tokens (event_id, token)
    values (new.id, encode(extensions.gen_random_bytes(16), 'hex'))
    on conflict (event_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists club_activities_share_token on public.club_activities;
create trigger club_activities_share_token
  after insert or update of visibility on public.club_activities
  for each row execute function public.tk_event_ensure_share_token();

create or replace function public.tk_event_rsvp_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.club_activities%rowtype;
  v_uid uuid := (select auth.uid());
  v_count integer;
  veh public.user_vehicles%rowtype;
  v_label text;
begin
  if tg_op = 'DELETE' then
    return old;
  end if;

  if v_uid is null then
    raise exception 'Sign in to RSVP' using errcode = '42501';
  end if;
  new.user_id := v_uid;

  select * into e from public.club_activities where id = new.event_id for update;
  if not found then
    raise exception 'That event was not found' using errcode = 'P0002';
  end if;
  if not public.tk_can_see_event(e.id)
     and current_setting('tk.event_invite_ok', true) is distinct from e.id::text then
    raise exception 'You cannot join that event' using errcode = '42501';
  end if;
  if e.status is distinct from 'published' and not public.tk_can_manage_event(e.id) then
    raise exception 'That event is not open for RSVPs' using errcode = '42501';
  end if;

  if e.capacity is not null then
    select count(*) into v_count
      from public.club_event_rsvps r
     where r.event_id = e.id
       and r.user_id is distinct from v_uid;
    if v_count >= e.capacity then
      raise exception 'That event is full' using errcode = 'P0001';
    end if;
  end if;

  if new.vehicle_id is not null then
    select * into veh from public.user_vehicles v where v.id = new.vehicle_id;
    if not found or veh.user_id is distinct from v_uid then
      raise exception 'Choose one of your saved vehicles, or leave vehicle blank.' using errcode = '42501';
    end if;
    v_label := btrim(concat_ws(' ', veh.year::text, veh.make, veh.model));
    if veh.nickname is not null and btrim(veh.nickname) <> '' then
      v_label := btrim(veh.nickname) || ' · ' || v_label;
    end if;
    new.vehicle_label := nullif(v_label, '');
  else
    new.vehicle_label := null;
  end if;

  return new;
end;
$$;

drop trigger if exists club_event_rsvps_before_write on public.club_event_rsvps;
create trigger club_event_rsvps_before_write
  before insert or update on public.club_event_rsvps
  for each row execute function public.tk_event_rsvp_before_write();

create or replace function public.tk_event_rsvp_count_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event uuid;
begin
  v_event := coalesce(new.event_id, old.event_id);
  update public.club_activities
     set rsvp_count = (
       select count(*) from public.club_event_rsvps r where r.event_id = v_event
     )
   where id = v_event;
  return coalesce(new, old);
end;
$$;

drop trigger if exists club_event_rsvps_count_sync on public.club_event_rsvps;
create trigger club_event_rsvps_count_sync
  after insert or delete on public.club_event_rsvps
  for each row execute function public.tk_event_rsvp_count_sync();

-- Backfill tokens for any private rows created before this trigger existed.
insert into public.club_event_share_tokens (event_id, token)
select e.id, encode(extensions.gen_random_bytes(16), 'hex')
  from public.club_activities e
 where e.visibility = 'private'
   and not exists (select 1 from public.club_event_share_tokens t where t.event_id = e.id);

-- ---------------------------------------------------------------- RLS
alter table public.club_event_rsvps enable row level security;
alter table public.club_event_share_tokens enable row level security;

drop policy if exists "club_activities_select_published" on public.club_activities;
drop policy if exists "club_activities_select_member" on public.club_activities;
drop policy if exists "club_activities_select_officer" on public.club_activities;
drop policy if exists "club_activities_select_host" on public.club_activities;
drop policy if exists "club_activities_select_rsvp" on public.club_activities;
drop policy if exists "club_activities_insert_officer" on public.club_activities;
drop policy if exists "club_activities_insert_group" on public.club_activities;
drop policy if exists "club_activities_update_officer" on public.club_activities;
drop policy if exists "club_activities_update_host" on public.club_activities;
drop policy if exists "club_activities_delete_officer" on public.club_activities;
drop policy if exists "club_activities_delete_host" on public.club_activities;

-- Public map / signed-out visitors: published + public + active club only.
create policy "club_activities_select_published" on public.club_activities for select to anon, authenticated
  using (
    status = 'published'
    and visibility = 'public'
    and club_id is not null
    and exists (
      select 1 from public.clubs c
       where c.id = club_activities.club_id
         and c.status = 'active'
    )
  );

create policy "club_activities_select_member" on public.club_activities for select to authenticated
  using (
    status = 'published'
    and club_id is not null
    and visibility in ('public', 'club')
    and public.tk_is_club_member(club_id)
  );

create policy "club_activities_select_officer" on public.club_activities for select to authenticated
  using (
    (club_id is not null and public.tk_is_club_officer(club_id))
    or (select public.tk_is_master())
  );

create policy "club_activities_select_host" on public.club_activities for select to authenticated
  using (created_by = (select auth.uid()));

create policy "club_activities_select_rsvp" on public.club_activities for select to authenticated
  using (
    exists (
      select 1 from public.club_event_rsvps r
       where r.event_id = club_activities.id
         and r.user_id = (select auth.uid())
    )
  );

create policy "club_activities_insert_officer" on public.club_activities for insert to authenticated
  with check (
    club_id is not null
    and (public.tk_is_club_officer(club_id) or (select public.tk_is_master()))
    and created_by = (select auth.uid())
    and is_sample = false
  );

-- Any signed-in user may host a private group event. It is never public.
create policy "club_activities_insert_group" on public.club_activities for insert to authenticated
  with check (
    club_id is null
    and visibility = 'private'
    and created_by = (select auth.uid())
    and is_sample = false
  );

create policy "club_activities_update_officer" on public.club_activities for update to authenticated
  using (
    (club_id is not null and (public.tk_is_club_officer(club_id) or (select public.tk_is_master())))
  )
  with check (
    (club_id is not null and (public.tk_is_club_officer(club_id) or (select public.tk_is_master())))
  );

create policy "club_activities_update_host" on public.club_activities for update to authenticated
  using (club_id is null and created_by = (select auth.uid()))
  with check (club_id is null and created_by = (select auth.uid()) and visibility = 'private');

create policy "club_activities_delete_officer" on public.club_activities for delete to authenticated
  using (
    (club_id is not null and (public.tk_is_club_officer(club_id) or (select public.tk_is_master())))
  );

create policy "club_activities_delete_host" on public.club_activities for delete to authenticated
  using (club_id is null and created_by = (select auth.uid()));

-- RSVPs: you see your own; hosts / officers see the event roster through the table as well as the RPC.
drop policy if exists club_event_rsvps_select on public.club_event_rsvps;
create policy club_event_rsvps_select on public.club_event_rsvps for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.tk_can_manage_event(event_id)
  );

drop policy if exists club_event_rsvps_insert on public.club_event_rsvps;
create policy club_event_rsvps_insert on public.club_event_rsvps for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists club_event_rsvps_update on public.club_event_rsvps;
create policy club_event_rsvps_update on public.club_event_rsvps for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists club_event_rsvps_delete on public.club_event_rsvps;
create policy club_event_rsvps_delete on public.club_event_rsvps for delete to authenticated
  using (user_id = (select auth.uid()) or public.tk_can_manage_event(event_id));

drop policy if exists club_event_share_tokens_select on public.club_event_share_tokens;
create policy club_event_share_tokens_select on public.club_event_share_tokens for select to authenticated
  using (public.tk_can_manage_event(event_id));

-- ---------------------------------------------------------------- grants
revoke all on public.club_event_rsvps, public.club_event_share_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.club_event_rsvps to authenticated;
grant select on public.club_event_share_tokens to authenticated;
grant all on public.club_event_rsvps, public.club_event_share_tokens to service_role;

-- club_activities already grants select to anon/authenticated. New columns inherit table grants.
-- share tokens live in a separate table so they are never part of a public event row.

-- ---------------------------------------------------------------- RPCs
create or replace function public.event_rsvp_join(p_event uuid, p_vehicle uuid default null, p_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
  v_cap integer;
  v_ok boolean;
begin
  if v_uid is null then
    raise exception 'Sign in to RSVP' using errcode = '42501';
  end if;
  v_ok := public.tk_can_see_event(p_event);
  if not v_ok and p_token is not null then
    select exists (
      select 1
        from public.club_activities e
        join public.club_event_share_tokens t on t.event_id = e.id
       where e.id = p_event
         and e.visibility = 'private'
         and t.token = btrim(p_token)
    ) into v_ok;
  end if;
  if not v_ok then
    raise exception 'You cannot join that event' using errcode = '42501';
  end if;
  perform set_config('tk.event_invite_ok', p_event::text, true);
  insert into public.club_event_rsvps (event_id, user_id, vehicle_id)
  values (p_event, v_uid, p_vehicle)
  on conflict (event_id, user_id) do update
    set vehicle_id = excluded.vehicle_id;
  select rsvp_count, capacity into v_count, v_cap
    from public.club_activities where id = p_event;
  return jsonb_build_object('joined', true, 'rsvp_count', v_count, 'capacity', v_cap);
end;
$$;

create or replace function public.event_rsvp_leave(p_event uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
  v_cap integer;
begin
  if v_uid is null then
    raise exception 'Sign in to change an RSVP' using errcode = '42501';
  end if;
  delete from public.club_event_rsvps
   where event_id = p_event and user_id = v_uid;
  select rsvp_count, capacity into v_count, v_cap
    from public.club_activities where id = p_event;
  return jsonb_build_object('joined', false, 'rsvp_count', coalesce(v_count, 0), 'capacity', v_cap);
end;
$$;

create or replace function public.event_attendees(p_event uuid)
returns table (
  user_id uuid,
  display_name text,
  vehicle_label text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.tk_can_manage_event(p_event) then
    raise exception 'Only the host or a club officer can see the attendee list' using errcode = '42501';
  end if;
  return query
    select r.user_id,
           coalesce(nullif(btrim(p.display_name), ''), 'Member'),
           r.vehicle_label
      from public.club_event_rsvps r
      left join public.profiles p on p.id = r.user_id
     where r.event_id = p_event
     order by r.created_at, p.display_name;
end;
$$;

create or replace function public.event_by_share_token(p_event uuid, p_token text)
returns setof public.club_activities
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_event is null or p_token is null or char_length(btrim(p_token)) < 16 then
    return;
  end if;
  return query
    select e.*
      from public.club_activities e
      join public.club_event_share_tokens t on t.event_id = e.id
     where e.id = p_event
       and t.token = btrim(p_token)
       and e.visibility = 'private';
end;
$$;

create or replace function public.event_share_token(p_event uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if not public.tk_can_manage_event(p_event) then
    raise exception 'Only the host or a club officer can copy the invite link' using errcode = '42501';
  end if;
  select t.token into v_token
    from public.club_event_share_tokens t
   where t.event_id = p_event;
  return v_token;
end;
$$;

create or replace function public.my_events()
returns table (
  id uuid,
  club_id uuid,
  club_name text,
  title text,
  event_date date,
  end_date date,
  start_time time,
  destination text,
  trail text,
  state text,
  nearest_town text,
  lat double precision,
  lon double precision,
  visibility text,
  status text,
  capacity integer,
  rsvp_count integer,
  my_role text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Sign in to see your events' using errcode = '42501';
  end if;
  return query
    select e.id,
           e.club_id,
           c.name,
           e.title,
           e.event_date,
           e.end_date,
           e.start_time,
           e.destination,
           e.trail,
           e.state,
           e.nearest_town,
           e.lat,
           e.lon,
           e.visibility,
           e.status,
           e.capacity,
           e.rsvp_count,
           case
             when e.created_by = v_uid then 'host'
             when e.club_id is not null and public.tk_is_club_officer(e.club_id) then 'officer'
             else 'going'
           end
      from public.club_activities e
      left join public.clubs c on c.id = e.club_id
     where (
         (e.end_date is null and e.event_date >= (timezone('utc', now()))::date - 1)
         or e.end_date >= (timezone('utc', now()))::date - 1
       )
       and (
         e.created_by = v_uid
         or exists (select 1 from public.club_event_rsvps r where r.event_id = e.id and r.user_id = v_uid)
         or (e.club_id is not null and public.tk_is_club_officer(e.club_id) and e.status = 'published')
       )
     order by e.event_date, e.start_time nulls last, e.title;
end;
$$;

revoke all on function
  public.event_rsvp_join(uuid, uuid, text),
  public.event_rsvp_leave(uuid),
  public.event_attendees(uuid),
  public.event_share_token(uuid),
  public.my_events()
  from public, anon;
grant execute on function
  public.event_rsvp_join(uuid, uuid, text),
  public.event_rsvp_leave(uuid),
  public.event_attendees(uuid),
  public.event_share_token(uuid),
  public.my_events()
  to authenticated;

revoke all on function public.event_by_share_token(uuid, text) from public;
grant execute on function public.event_by_share_token(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------- keep delete_my_account() working
-- RSVPs cascade from auth.users. Hosted club events stay; created_by is already ON DELETE SET NULL.
-- Private group events also stay for remaining guests, with the host link cleared.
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
  'Deletes the signed-in account and private data. Ratings and suggested pins stay with the user reference cleared. Event RSVPs are removed; hosted events stay with created_by cleared.';
