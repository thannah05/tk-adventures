-- TK Adventure Co. V2 Phase 4: club branding, rolling map window, geo-enabled club events, master access, and club-logos storage.
-- Run after clubs.sql, club_pages.sql, and account_types.sql. Safe to run more than once (idempotent).

-- ---------------------------------------------------------------- public.clubs additions
alter table public.clubs add column if not exists logo_path         text;
alter table public.clubs add column if not exists event_window_days integer not null default 14;
alter table public.clubs add column if not exists map_color         text not null default '#2563eb';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clubs_logo_path_len' and conrelid = 'public.clubs'::regclass) then
    alter table public.clubs add constraint clubs_logo_path_len
      check (logo_path is null or char_length(logo_path) <= 300);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'clubs_event_window_days' and conrelid = 'public.clubs'::regclass) then
    alter table public.clubs add constraint clubs_event_window_days
      check (event_window_days between 1 and 366);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'clubs_map_color' and conrelid = 'public.clubs'::regclass) then
    alter table public.clubs add constraint clubs_map_color
      check (map_color ~ '^#[0-9a-fA-F]{6}$');
  end if;
end;
$$;

grant update (logo_path, event_window_days, map_color) on public.clubs to authenticated;

-- ---------------------------------------------------------------- public.club_activities additions
alter table public.club_activities add column if not exists lat       double precision;
alter table public.club_activities add column if not exists lon       double precision;
alter table public.club_activities add column if not exists state     text;
alter table public.club_activities add column if not exists end_date  date;
alter table public.club_activities add column if not exists place_key text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'club_activities_lat' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_lat
      check (lat is null or (lat between -90 and 90));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_lon' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_lon
      check (lon is null or (lon between -180 and 180));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_state' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_state
      check (state is null or state ~ '^[A-Z]{2}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_end_date' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_end_date
      check (end_date is null or end_date >= event_date);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'club_activities_place_key_len' and conrelid = 'public.club_activities'::regclass) then
    alter table public.club_activities add constraint club_activities_place_key_len
      check (place_key is null or char_length(place_key) <= 160);
  end if;
end;
$$;

create index if not exists club_activities_club_idx
  on public.club_activities (club_id, event_date);

create index if not exists club_activities_published_geo_idx
  on public.club_activities (event_date)
  where status = 'published' and lat is not null and lon is not null;

-- ---------------------------------------------------------------- RLS: add master access alongside officers
drop policy if exists "clubs_update_officer" on public.clubs;
create policy "clubs_update_officer" on public.clubs for update to authenticated
  using (public.tk_is_club_officer(id) or (select public.tk_is_master()))
  with check (public.tk_is_club_officer(id) or (select public.tk_is_master()));

drop policy if exists "clubs_delete_president" on public.clubs;
create policy "clubs_delete_president" on public.clubs for delete to authenticated
  using ((public.tk_is_club_president(id) or (select public.tk_is_master())) and not is_sample);

drop policy if exists "club_members_select" on public.club_members;
create policy "club_members_select" on public.club_members for select to authenticated
  using (user_id = (select auth.uid()) or public.tk_is_club_officer(club_id) or (select public.tk_is_master()));

drop policy if exists "club_activities_select_published" on public.club_activities;
drop policy if exists "club_activities_select_officer"   on public.club_activities;
drop policy if exists "club_activities_insert_officer"   on public.club_activities;
drop policy if exists "club_activities_update_officer"   on public.club_activities;
drop policy if exists "club_activities_delete_officer"   on public.club_activities;

create policy "club_activities_select_published" on public.club_activities for select to anon, authenticated
  using (status = 'published');

create policy "club_activities_select_officer" on public.club_activities for select to authenticated
  using (public.tk_is_club_officer(club_id) or (select public.tk_is_master()));

create policy "club_activities_insert_officer" on public.club_activities for insert to authenticated
  with check (
    (public.tk_is_club_officer(club_id) or (select public.tk_is_master()))
    and created_by = (select auth.uid())
    and is_sample = false
  );

create policy "club_activities_update_officer" on public.club_activities for update to authenticated
  using (public.tk_is_club_officer(club_id) or (select public.tk_is_master()))
  with check (public.tk_is_club_officer(club_id) or (select public.tk_is_master()));

create policy "club_activities_delete_officer" on public.club_activities for delete to authenticated
  using (public.tk_is_club_officer(club_id) or (select public.tk_is_master()));

-- ---------------------------------------------------------------- club-logos public storage bucket & RLS
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'club-logos',
  'club-logos',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.tk_can_manage_club_logo(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_folder  text;
  v_club_id uuid;
begin
  if public.tk_is_master() then
    return true;
  end if;
  v_folder := (storage.foldername(p_object_name))[1];
  if v_folder is null or v_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_club_id := v_folder::uuid;
  return public.tk_is_club_officer(v_club_id);
end;
$$;

revoke all on function public.tk_can_manage_club_logo(text) from public, anon;
grant execute on function public.tk_can_manage_club_logo(text) to authenticated;

drop policy if exists "club_logos_select_public"  on storage.objects;
drop policy if exists "club_logos_insert_officer" on storage.objects;
drop policy if exists "club_logos_update_officer" on storage.objects;
drop policy if exists "club_logos_delete_officer" on storage.objects;

create policy "club_logos_select_public" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'club-logos');

create policy "club_logos_insert_officer" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'club-logos' and public.tk_can_manage_club_logo(name));

create policy "club_logos_update_officer" on storage.objects
  for update to authenticated
  using (bucket_id = 'club-logos' and public.tk_can_manage_club_logo(name))
  with check (bucket_id = 'club-logos' and public.tk_can_manage_club_logo(name));

create policy "club_logos_delete_officer" on storage.objects
  for delete to authenticated
  using (bucket_id = 'club-logos' and public.tk_can_manage_club_logo(name));
