-- TK Adventure Co. accounts schema for Supabase.
-- Safe to run more than once (idempotent). Run it with supabase/apply.sh or paste
-- it into the Supabase SQL Editor.
--
-- Every table has row level security (RLS) on, and every policy checks that the
-- row belongs to the signed-in user, so nobody can read or change anyone else's data.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- helpers
create or replace function public.tk_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text,
  display_name  text,
  avatar_path   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint profiles_display_name_len check (display_name is null or char_length(display_name) <= 60),
  constraint profiles_avatar_path_len  check (avatar_path  is null or char_length(avatar_path)  <= 300)
);

-- ---------------------------------------------------------------- rigs (one per user)
create table if not exists public.rigs (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  make        text,
  model       text,
  year        integer,
  lift        text,
  tire_size   text,
  winch       text,
  lockers     text,
  skids       text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint rigs_year_range check (year is null or (year between 1900 and 2100)),
  constraint rigs_text_len check (
    coalesce(char_length(make), 0) <= 60 and coalesce(char_length(model), 0) <= 60 and
    coalesce(char_length(lift), 0) <= 80 and coalesce(char_length(tire_size), 0) <= 60 and
    coalesce(char_length(winch), 0) <= 80 and coalesce(char_length(lockers), 0) <= 80 and
    coalesce(char_length(skids), 0) <= 80 and coalesce(char_length(notes), 0) <= 1000
  )
);

-- ---------------------------------------------------------------- activity preferences (one row per user)
create table if not exists public.preferences (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  activities  text[] not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint preferences_activities_allowed
    check (activities <@ array['offroad', 'overland', 'hiking', 'camping']::text[])
);

-- ---------------------------------------------------------------- saved itineraries
create table if not exists public.itineraries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null,
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint itineraries_name_len check (char_length(name) between 1 and 80),
  constraint itineraries_data_size check (pg_column_size(data) <= 100000)
);
create index if not exists itineraries_user_idx on public.itineraries (user_id, updated_at desc);

-- ---------------------------------------------------------------- updated_at triggers
drop trigger if exists profiles_set_updated_at    on public.profiles;
create trigger profiles_set_updated_at    before update on public.profiles    for each row execute function public.tk_set_updated_at();
drop trigger if exists rigs_set_updated_at        on public.rigs;
create trigger rigs_set_updated_at        before update on public.rigs        for each row execute function public.tk_set_updated_at();
drop trigger if exists preferences_set_updated_at on public.preferences;
create trigger preferences_set_updated_at before update on public.preferences for each row execute function public.tk_set_updated_at();
drop trigger if exists itineraries_set_updated_at on public.itineraries;
create trigger itineraries_set_updated_at before update on public.itineraries for each row execute function public.tk_set_updated_at();

-- ---------------------------------------------------------------- auto-create a profile for each new auth user
create or replace function public.tk_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists tk_on_auth_user_created on auth.users;
create trigger tk_on_auth_user_created
  after insert on auth.users
  for each row execute function public.tk_handle_new_user();

-- ---------------------------------------------------------------- row level security
alter table public.profiles    enable row level security;
alter table public.rigs        enable row level security;
alter table public.preferences enable row level security;
alter table public.itineraries enable row level security;

-- profiles: key column is id
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_insert_own" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "profiles_delete_own" on public.profiles for delete to authenticated using ((select auth.uid()) = id);

-- rigs, preferences, itineraries: key column is user_id
drop policy if exists "rigs_select_own" on public.rigs;
drop policy if exists "rigs_insert_own" on public.rigs;
drop policy if exists "rigs_update_own" on public.rigs;
drop policy if exists "rigs_delete_own" on public.rigs;
create policy "rigs_select_own" on public.rigs for select to authenticated using ((select auth.uid()) = user_id);
create policy "rigs_insert_own" on public.rigs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "rigs_update_own" on public.rigs for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "rigs_delete_own" on public.rigs for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "preferences_select_own" on public.preferences;
drop policy if exists "preferences_insert_own" on public.preferences;
drop policy if exists "preferences_update_own" on public.preferences;
drop policy if exists "preferences_delete_own" on public.preferences;
create policy "preferences_select_own" on public.preferences for select to authenticated using ((select auth.uid()) = user_id);
create policy "preferences_insert_own" on public.preferences for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "preferences_update_own" on public.preferences for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "preferences_delete_own" on public.preferences for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "itineraries_select_own" on public.itineraries;
drop policy if exists "itineraries_insert_own" on public.itineraries;
drop policy if exists "itineraries_update_own" on public.itineraries;
drop policy if exists "itineraries_delete_own" on public.itineraries;
create policy "itineraries_select_own" on public.itineraries for select to authenticated using ((select auth.uid()) = user_id);
create policy "itineraries_insert_own" on public.itineraries for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "itineraries_update_own" on public.itineraries for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "itineraries_delete_own" on public.itineraries for delete to authenticated using ((select auth.uid()) = user_id);

-- Signed-out visitors (anon role) get no table access at all.
revoke all on public.profiles, public.rigs, public.preferences, public.itineraries from anon;
grant select, insert, update, delete on public.profiles, public.rigs, public.preferences, public.itineraries to authenticated;

-- ---------------------------------------------------------------- avatars storage bucket
-- Private bucket, 2 MB limit, images only. Files live at {user_id}/<file name>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatars_select_own" on storage.objects;
drop policy if exists "avatars_insert_own" on storage.objects;
drop policy if exists "avatars_update_own" on storage.objects;
drop policy if exists "avatars_delete_own" on storage.objects;
create policy "avatars_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
