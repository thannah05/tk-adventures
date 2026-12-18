-- TK Adventure Co. V2 Phase 6: Master Admin panel support.
-- Adds club moderation status (pending / active / suspended), hides pending and suspended
-- clubs (and their events) from the public while keeping them visible to club members,
-- officers and the master account, and adds master-only SECURITY DEFINER RPCs used by
-- js/master-admin.js. Run after clubs.sql, club_pages.sql, account_types.sql and club_events_v2.sql.
-- Safe to run more than once (idempotent).

-- ---------------------------------------------------------------- clubs.status
alter table public.clubs add column if not exists status text not null default 'active';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'clubs_status_check' and conrelid = 'public.clubs'::regclass) then
    alter table public.clubs add constraint clubs_status_check
      check (status in ('pending', 'active', 'suspended'));
  end if;
end $$;

create index if not exists clubs_status_idx on public.clubs (status);

-- Column-level SELECT grants (clubs uses column grants): expose status for reads.
grant select (status) on public.clubs to anon, authenticated;
-- Status changes only happen through tk_admin_set_club_status (master). Club officers cannot
-- approve or un-suspend their own club through the API.
revoke update (status) on public.clubs from anon, authenticated;

-- ---------------------------------------------------------------- helper: caller belongs to a club (any role)
create or replace function public.tk_is_club_member(p_club uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.club_members m
     where m.club_id = p_club
       and m.user_id = (select auth.uid())
  );
$$;
revoke all on function public.tk_is_club_member(uuid) from public, anon;
grant execute on function public.tk_is_club_member(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- RLS: public sees only active clubs
drop policy if exists "clubs_select_public" on public.clubs;
drop policy if exists "clubs_select_anon_active" on public.clubs;
drop policy if exists "clubs_select_visible" on public.clubs;

create policy "clubs_select_anon_active" on public.clubs for select to anon
  using (status = 'active');

create policy "clubs_select_visible" on public.clubs for select to authenticated
  using (
    status = 'active'
    or (select public.tk_is_master())
    or public.tk_is_club_member(id)
  );

-- ---------------------------------------------------------------- RLS: public sees published events of active clubs only
drop policy if exists "club_activities_select_published" on public.club_activities;
drop policy if exists "club_activities_select_member" on public.club_activities;

create policy "club_activities_select_published" on public.club_activities for select to anon, authenticated
  using (
    status = 'published'
    and exists (
      select 1 from public.clubs c
       where c.id = club_activities.club_id
         and c.status = 'active'
    )
  );

-- Members of a pending or suspended club keep seeing its published events in their dashboard.
create policy "club_activities_select_member" on public.club_activities for select to authenticated
  using (status = 'published' and public.tk_is_club_member(club_id));

-- club_activities_select_officer (officers OR master, any event status) is unchanged.

-- ---------------------------------------------------------------- RPC: list accounts
create or replace function public.tk_admin_list_accounts()
returns table (
  id uuid,
  email text,
  username text,
  display_name text,
  account_type text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  club_count bigint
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
           p.created_at,
           u.last_sign_in_at,
           (select count(*) from public.club_members m where m.user_id = p.id)
      from public.profiles p
      left join auth.users u on u.id = p.id
     order by p.created_at desc, p.username;
end;
$$;
revoke all on function public.tk_admin_list_accounts() from public, anon;
grant execute on function public.tk_admin_list_accounts() to authenticated;

-- ---------------------------------------------------------------- RPC: list clubs
create or replace function public.tk_admin_list_clubs()
returns table (
  id uuid,
  name text,
  status text,
  logo_path text,
  map_color text,
  event_window_days integer,
  vehicle_focus text,
  contact_link text,
  created_at timestamptz,
  member_count bigint,
  event_count bigint,
  published_event_count bigint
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
    select c.id,
           c.name,
           c.status,
           c.logo_path,
           c.map_color,
           c.event_window_days,
           c.vehicle_focus,
           c.contact_link,
           c.created_at,
           (select count(*) from public.club_members m where m.club_id = c.id),
           (select count(*) from public.club_activities a where a.club_id = c.id),
           (select count(*) from public.club_activities a where a.club_id = c.id and a.status = 'published')
      from public.clubs c
     order by case c.status when 'pending' then 0 when 'active' then 1 else 2 end,
              lower(c.name);
end;
$$;
revoke all on function public.tk_admin_list_clubs() from public, anon;
grant execute on function public.tk_admin_list_clubs() to authenticated;

-- ---------------------------------------------------------------- RPC: set club status
create or replace function public.tk_admin_set_club_status(target_club_id uuid, new_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.tk_is_master() then
    raise exception 'Forbidden: master account required' using errcode = '42501';
  end if;
  if new_status is null or new_status not in ('pending', 'active', 'suspended') then
    raise exception 'Club status must be pending, active or suspended.' using errcode = '22023';
  end if;
  update public.clubs c set status = new_status where c.id = target_club_id;
  if not found then
    raise exception 'No club found with that id.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', target_club_id, 'status', new_status);
end;
$$;
revoke all on function public.tk_admin_set_club_status(uuid, text) from public, anon;
grant execute on function public.tk_admin_set_club_status(uuid, text) to authenticated;

-- ---------------------------------------------------------------- RPC: clear club logo (returns previous path)
create or replace function public.tk_admin_clear_club_logo(target_club_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  prev text;
begin
  if not public.tk_is_master() then
    raise exception 'Forbidden: master account required' using errcode = '42501';
  end if;
  select c.logo_path into prev from public.clubs c where c.id = target_club_id for update;
  if not found then
    raise exception 'No club found with that id.' using errcode = 'P0002';
  end if;
  update public.clubs c set logo_path = null where c.id = target_club_id;
  return prev;
end;
$$;
revoke all on function public.tk_admin_clear_club_logo(uuid) from public, anon;
grant execute on function public.tk_admin_clear_club_logo(uuid) to authenticated;

-- ---------------------------------------------------------------- RPC: list all club activities
create or replace function public.tk_admin_list_activities()
returns table (
  id uuid,
  club_id uuid,
  club_name text,
  club_status text,
  map_color text,
  title text,
  event_date date,
  end_date date,
  start_time time,
  meeting_point text,
  destination text,
  trail text,
  state text,
  difficulty text,
  status text,
  lat double precision,
  lon double precision,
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
    select a.id,
           a.club_id,
           c.name,
           c.status,
           c.map_color,
           a.title,
           a.event_date,
           a.end_date,
           a.start_time,
           a.meeting_point,
           a.destination,
           a.trail,
           a.state,
           a.difficulty,
           a.status,
           a.lat,
           a.lon,
           a.created_at
      from public.club_activities a
      join public.clubs c on c.id = a.club_id
     order by a.event_date desc, lower(a.title);
end;
$$;
revoke all on function public.tk_admin_list_activities() from public, anon;
grant execute on function public.tk_admin_list_activities() to authenticated;

-- ---------------------------------------------------------------- RPC: publish / unpublish an activity
create or replace function public.tk_admin_set_activity_status(target_activity_id uuid, new_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.tk_is_master() then
    raise exception 'Forbidden: master account required' using errcode = '42501';
  end if;
  if new_status is null or new_status not in ('draft', 'published') then
    raise exception 'Event status must be draft or published.' using errcode = '22023';
  end if;
  update public.club_activities a set status = new_status where a.id = target_activity_id;
  if not found then
    raise exception 'No club event found with that id.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', target_activity_id, 'status', new_status);
end;
$$;
revoke all on function public.tk_admin_set_activity_status(uuid, text) from public, anon;
grant execute on function public.tk_admin_set_activity_status(uuid, text) to authenticated;

-- ---------------------------------------------------------------- RPC: delete an activity
create or replace function public.tk_admin_delete_activity(target_activity_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.tk_is_master() then
    raise exception 'Forbidden: master account required' using errcode = '42501';
  end if;
  delete from public.club_activities a where a.id = target_activity_id;
  if not found then
    raise exception 'No club event found with that id.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', target_activity_id, 'deleted', true);
end;
$$;
revoke all on function public.tk_admin_delete_activity(uuid) from public, anon;
grant execute on function public.tk_admin_delete_activity(uuid) to authenticated;

-- Account role changes reuse public.tk_set_account_type(target_user_id uuid, new_account_type text),
-- which already requires master and protects the last master account.
