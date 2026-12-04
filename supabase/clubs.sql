-- TK Adventures club logins: clubs, membership with roles, and club activities.
-- Run after schema.sql. Safe to run more than once (idempotent).
--
-- Model: a person logs in personally. If they hold the role of president or sponsor in a club,
-- the account portal lets them plan that club's activities; members can only see their clubs.
-- Published activities are public (they show on clubs.html); drafts are visible to officers only.
-- New clubs are created by the site owner (SQL), because clubs are meant to be verified first.

-- ---------------------------------------------------------------- tables
create table if not exists public.clubs (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  description  text,
  home_base    text,
  website_url  text,
  is_sample    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint clubs_name_len check (char_length(name) between 2 and 80),
  constraint clubs_description_len check (description is null or char_length(description) <= 1000),
  constraint clubs_home_base_len check (home_base is null or char_length(home_base) <= 120),
  constraint clubs_website_url check (website_url is null or (char_length(website_url) <= 300 and website_url ~* '^https?://'))
);
create unique index if not exists clubs_name_lower_key on public.clubs (lower(name));

create table if not exists public.club_members (
  club_id     uuid not null references public.clubs (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        text not null default 'member',
  created_at  timestamptz not null default now(),
  primary key (club_id, user_id),
  constraint club_members_role check (role in ('president', 'sponsor', 'member'))
);
create index if not exists club_members_user_idx on public.club_members (user_id);

create table if not exists public.club_activities (
  id             uuid primary key default gen_random_uuid(),
  club_id        uuid not null references public.clubs (id) on delete cascade,
  title          text not null,
  event_date     date not null,
  start_time     time,
  meeting_point  text,
  destination    text,
  trail          text,
  difficulty     text,
  description    text,
  status         text not null default 'published',
  is_sample      boolean not null default false,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint club_activities_title_len check (char_length(title) between 1 and 100),
  constraint club_activities_meeting_len check (meeting_point is null or char_length(meeting_point) <= 200),
  constraint club_activities_dest_len check (destination is null or char_length(destination) <= 200),
  constraint club_activities_trail_len check (trail is null or char_length(trail) <= 120),
  constraint club_activities_desc_len check (description is null or char_length(description) <= 2000),
  constraint club_activities_difficulty check (difficulty is null or difficulty in ('easy', 'moderate', 'difficult', 'extreme')),
  constraint club_activities_status check (status in ('draft', 'published'))
);
create index if not exists club_activities_club_idx on public.club_activities (club_id, event_date);
create index if not exists club_activities_public_idx on public.club_activities (event_date) where status = 'published';

drop trigger if exists clubs_set_updated_at on public.clubs;
create trigger clubs_set_updated_at before update on public.clubs for each row execute function public.tk_set_updated_at();
drop trigger if exists club_activities_set_updated_at on public.club_activities;
create trigger club_activities_set_updated_at before update on public.club_activities for each row execute function public.tk_set_updated_at();

-- ---------------------------------------------------------------- role helpers (security definer, so RLS does not recurse)
create or replace function public.tk_is_club_officer(p_club uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.club_members m
     where m.club_id = p_club
       and m.user_id = (select auth.uid())
       and m.role in ('president', 'sponsor')
  );
$$;

create or replace function public.tk_is_club_president(p_club uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.club_members m
     where m.club_id = p_club
       and m.user_id = (select auth.uid())
       and m.role = 'president'
  );
$$;

revoke all on function public.tk_is_club_officer(uuid), public.tk_is_club_president(uuid) from public, anon;
grant execute on function public.tk_is_club_officer(uuid), public.tk_is_club_president(uuid) to authenticated;

-- ---------------------------------------------------------------- roster RPCs (the president manages members by username)
create or replace function public.club_roster(p_club uuid)
returns table (user_id uuid, username text, display_name text, role text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.tk_is_club_officer(p_club) then
    raise exception 'Only a club president or sponsor can see the roster' using errcode = '42501';
  end if;
  return query
    select m.user_id, p.username, p.display_name, m.role
      from public.club_members m
      left join public.profiles p on p.id = m.user_id
     where m.club_id = p_club
     order by case m.role when 'president' then 0 when 'sponsor' then 1 else 2 end, p.display_name;
end;
$$;

create or replace function public.club_add_member(p_club uuid, p_username text, p_role text default 'member')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_existing text;
begin
  if not public.tk_is_club_president(p_club) then
    raise exception 'Only the club president can add members' using errcode = '42501';
  end if;
  if p_role not in ('sponsor', 'member') then
    raise exception 'Role must be sponsor or member' using errcode = '22023';
  end if;
  select id into v_user from public.profiles where lower(username) = lower(btrim(p_username));
  if v_user is null then
    raise exception 'No account has the username "%"', btrim(p_username) using errcode = 'P0002';
  end if;
  select role into v_existing from public.club_members where club_id = p_club and user_id = v_user;
  if v_existing = 'president' then
    raise exception 'The president''s role cannot be changed here' using errcode = '22023';
  end if;
  insert into public.club_members (club_id, user_id, role) values (p_club, v_user, p_role)
  on conflict (club_id, user_id) do update set role = excluded.role;
end;
$$;

create or replace function public.club_remove_member(p_club uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.tk_is_club_president(p_club) then
    raise exception 'Only the club president can remove members' using errcode = '42501';
  end if;
  delete from public.club_members where club_id = p_club and user_id = p_user and role <> 'president';
end;
$$;

revoke all on function public.club_roster(uuid), public.club_add_member(uuid, text, text), public.club_remove_member(uuid, uuid) from public, anon;
grant execute on function public.club_roster(uuid), public.club_add_member(uuid, text, text), public.club_remove_member(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- row level security
alter table public.clubs           enable row level security;
alter table public.club_members    enable row level security;
alter table public.club_activities enable row level security;

-- clubs: publicly readable (names and descriptions are shown on clubs.html). Created and edited by the site owner via SQL.
drop policy if exists "clubs_select_public" on public.clubs;
create policy "clubs_select_public" on public.clubs for select to anon, authenticated using (true);

-- club_members: you see your own memberships; officers see their club's roster. Changes only through the RPCs above.
drop policy if exists "club_members_select" on public.club_members;
create policy "club_members_select" on public.club_members for select to authenticated
  using (user_id = (select auth.uid()) or public.tk_is_club_officer(club_id));

-- club_activities: published = public; drafts = that club's officers; only officers write.
drop policy if exists "club_activities_select_published" on public.club_activities;
drop policy if exists "club_activities_select_officer"   on public.club_activities;
drop policy if exists "club_activities_insert_officer"   on public.club_activities;
drop policy if exists "club_activities_update_officer"   on public.club_activities;
drop policy if exists "club_activities_delete_officer"   on public.club_activities;
create policy "club_activities_select_published" on public.club_activities for select to anon, authenticated
  using (status = 'published');
create policy "club_activities_select_officer" on public.club_activities for select to authenticated
  using (public.tk_is_club_officer(club_id));
create policy "club_activities_insert_officer" on public.club_activities for insert to authenticated
  with check (public.tk_is_club_officer(club_id) and created_by = (select auth.uid()) and is_sample = false);
create policy "club_activities_update_officer" on public.club_activities for update to authenticated
  using (public.tk_is_club_officer(club_id))
  with check (public.tk_is_club_officer(club_id));
create policy "club_activities_delete_officer" on public.club_activities for delete to authenticated
  using (public.tk_is_club_officer(club_id));

-- ---------------------------------------------------------------- grants
revoke all on public.clubs, public.club_members, public.club_activities from anon, authenticated;
grant select on public.clubs to anon, authenticated;
grant select on public.club_members to authenticated;
grant select on public.club_activities to anon, authenticated;
grant insert, update, delete on public.club_activities to authenticated;
