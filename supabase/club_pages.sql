-- TK Adventure Co. club pages: create a club, public club details, officer editing, and safe member management.
-- Run after clubs.sql. Safe to run more than once (idempotent).
--
-- What changes:
--  * clubs gets vehicle_focus, contact_link and created_by.
--  * Any signed-in user can create a club with club_create(); they become its president automatically.
--  * Presidents and sponsors can edit club details (RLS update policy, limited to safe columns).
--  * Only the president can delete a (non-sample) club.
--  * Membership changes go through security-definer functions, so profiles and auth.users are never exposed:
--      club_add_member (by username or email), club_set_role, club_remove_member, club_leave.
--    A club always keeps at least one president, enforced inside those functions under a row lock.
--  * club_officers() and club_member_count() give the public page its officers and member count
--    (display name and role only, no usernames, emails or ids).

-- ---------------------------------------------------------------- columns
alter table public.clubs add column if not exists vehicle_focus text;
alter table public.clubs add column if not exists contact_link  text;
alter table public.clubs add column if not exists created_by    uuid references auth.users (id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clubs_vehicle_focus' and conrelid = 'public.clubs'::regclass) then
    alter table public.clubs add constraint clubs_vehicle_focus
      check (vehicle_focus is null or vehicle_focus in ('jeep', 'overland', 'atv_utv', 'rock_crawling', 'truck_4x4', 'mixed', 'other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'clubs_contact_link' and conrelid = 'public.clubs'::regclass) then
    alter table public.clubs add constraint clubs_contact_link
      check (contact_link is null or (char_length(contact_link) <= 300 and contact_link ~* '^(https?://|mailto:)'));
  end if;
end;
$$;

-- ---------------------------------------------------------------- create a club
create or replace function public.club_create(
  p_name text, p_home_base text, p_description text,
  p_website_url text, p_contact_link text, p_vehicle_focus text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to create a club' using errcode = '42501';
  end if;
  if (select count(*) from public.clubs where created_by = v_uid and not is_sample) >= 5 then
    raise exception 'You can create up to 5 clubs' using errcode = '54000';
  end if;
  insert into public.clubs (name, home_base, description, website_url, contact_link, vehicle_focus, created_by)
  values (
    btrim(p_name), nullif(btrim(p_home_base), ''), nullif(btrim(p_description), ''),
    nullif(btrim(p_website_url), ''), nullif(btrim(p_contact_link), ''), nullif(btrim(p_vehicle_focus), ''), v_uid
  )
  returning id into v_id;
  insert into public.club_members (club_id, user_id, role) values (v_id, v_uid, 'president');
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- membership functions
drop function if exists public.club_add_member(uuid, text, text);
create or replace function public.club_add_member(p_club uuid, p_identifier text, p_role text default 'member')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_ident text := btrim(coalesce(p_identifier, ''));
begin
  if not public.tk_is_club_president(p_club) then
    raise exception 'Only a club president can add members' using errcode = '42501';
  end if;
  if p_role not in ('president', 'sponsor', 'member') then
    raise exception 'Role must be president, sponsor or member' using errcode = '22023';
  end if;
  if v_ident = '' then
    raise exception 'Enter a username or email' using errcode = '22023';
  end if;
  if position('@' in v_ident) > 0 then
    select id into v_user from auth.users where lower(email) = lower(v_ident) limit 1;
  else
    select id into v_user from public.profiles
     where lower(username) = regexp_replace(lower(v_ident), '[^a-z0-9]', '', 'g') limit 1;
  end if;
  if v_user is null then
    raise exception 'No account found for that username or email';
  end if;
  perform 1 from public.clubs where id = p_club for update;
  if exists (select 1 from public.club_members where club_id = p_club and user_id = v_user) then
    raise exception 'That person is already in this club. Change their role in the member list.' using errcode = '23505';
  end if;
  insert into public.club_members (club_id, user_id, role) values (p_club, v_user, p_role);
end;
$$;

create or replace function public.club_set_role(p_club uuid, p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if not public.tk_is_club_president(p_club) then
    raise exception 'Only a club president can change roles' using errcode = '42501';
  end if;
  if p_role not in ('president', 'sponsor', 'member') then
    raise exception 'Role must be president, sponsor or member' using errcode = '22023';
  end if;
  perform 1 from public.clubs where id = p_club for update;
  select role into v_old from public.club_members where club_id = p_club and user_id = p_user;
  if v_old is null then
    raise exception 'That person is not in this club';
  end if;
  if v_old = 'president' and p_role <> 'president'
     and (select count(*) from public.club_members where club_id = p_club and role = 'president') <= 1 then
    raise exception 'A club needs a president. Make someone else president first.' using errcode = '23514';
  end if;
  update public.club_members set role = p_role where club_id = p_club and user_id = p_user;
end;
$$;

drop function if exists public.club_remove_member(uuid, uuid);
create or replace function public.club_remove_member(p_club uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if not public.tk_is_club_president(p_club) then
    raise exception 'Only a club president can remove members' using errcode = '42501';
  end if;
  perform 1 from public.clubs where id = p_club for update;
  select role into v_old from public.club_members where club_id = p_club and user_id = p_user;
  if v_old is null then
    return;
  end if;
  if v_old = 'president'
     and (select count(*) from public.club_members where club_id = p_club and role = 'president') <= 1 then
    raise exception 'A club needs a president. Make someone else president first.' using errcode = '23514';
  end if;
  delete from public.club_members where club_id = p_club and user_id = p_user;
end;
$$;

create or replace function public.club_leave(p_club uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_old text;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  perform 1 from public.clubs where id = p_club for update;
  select role into v_old from public.club_members where club_id = p_club and user_id = v_uid;
  if v_old is null then
    raise exception 'You are not in this club';
  end if;
  if v_old = 'president'
     and (select count(*) from public.club_members where club_id = p_club and role = 'president') <= 1 then
    raise exception 'You are the only president. Make someone else president before you leave.' using errcode = '23514';
  end if;
  delete from public.club_members where club_id = p_club and user_id = v_uid;
end;
$$;

-- ---------------------------------------------------------------- public info for the club page
create or replace function public.club_officers(p_club uuid)
returns table (display_name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p.display_name, p.username, 'Member') as display_name, m.role
    from public.club_members m
    left join public.profiles p on p.id = m.user_id
   where m.club_id = p_club and m.role in ('president', 'sponsor')
   order by case m.role when 'president' then 0 else 1 end, 1;
$$;

create or replace function public.club_member_count(p_club uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.club_members where club_id = p_club;
$$;

-- ---------------------------------------------------------------- function privileges
revoke all on function
  public.club_create(text, text, text, text, text, text),
  public.club_add_member(uuid, text, text),
  public.club_set_role(uuid, uuid, text),
  public.club_remove_member(uuid, uuid),
  public.club_leave(uuid),
  public.club_officers(uuid),
  public.club_member_count(uuid)
  from public, anon, authenticated;
grant execute on function
  public.club_create(text, text, text, text, text, text),
  public.club_add_member(uuid, text, text),
  public.club_set_role(uuid, uuid, text),
  public.club_remove_member(uuid, uuid),
  public.club_leave(uuid)
  to authenticated;
grant execute on function public.club_officers(uuid), public.club_member_count(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- RLS: officers edit details, president deletes
drop policy if exists "clubs_update_officer" on public.clubs;
create policy "clubs_update_officer" on public.clubs for update to authenticated
  using (public.tk_is_club_officer(id))
  with check (public.tk_is_club_officer(id));

drop policy if exists "clubs_delete_president" on public.clubs;
create policy "clubs_delete_president" on public.clubs for delete to authenticated
  using (public.tk_is_club_president(id) and not is_sample);

-- Only these columns can be edited directly; id, is_sample and created_by cannot.
grant update (name, description, home_base, website_url, contact_link, vehicle_focus) on public.clubs to authenticated;
grant delete on public.clubs to authenticated;
