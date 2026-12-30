#!/usr/bin/env bash
# Local Postgres check for supabase/private_camp_spots.sql.
# Applies the full repo schema in order. Does not touch the live TKA database.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${TK_CAMP_SPOTS_DB:-tk_private_camp_spots_test}"
PSQL=(sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$DB")

sudo -u postgres psql -v ON_ERROR_STOP=1 -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$DB' and pid <> pg_backend_pid();" >/dev/null
sudo -u postgres dropdb --if-exists "$DB"
sudo -u postgres createdb "$DB"

"${PSQL[@]}" <<'SQL'
do $$ begin
  create role anon nologin;
exception when duplicate_object then null; end $$;
do $$ begin
  create role authenticated nologin;
exception when duplicate_object then null; end $$;
do $$ begin
  create role service_role nologin bypassrls;
exception when duplicate_object then null; end $$;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant select, insert, update, delete on auth.users to postgres;

create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  name text,
  public boolean,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text,
  name text
);
create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select string_to_array(name, '/')
$$;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects, storage.buckets to authenticated, service_role;
grant select on storage.objects, storage.buckets to anon;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema extensions to anon, authenticated, service_role;
SQL

apply() {
  echo "==> $1"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$DB" -f "$ROOT/supabase/$1"
}

apply schema.sql
apply clubs.sql
apply club_pages.sql
apply account_types.sql
apply favorites.sql
apply club_events_v2.sql
apply master_admin.sql
apply club_join_notify.sql
apply custom_places.sql
apply outdoor_places.sql
apply outdoor_places_photos.sql
apply outdoor_places_fast_import.sql
apply map_cells.sql
apply trail_ratings.sql
apply saved_areas.sql
apply gpx_limits.sql
apply place_suggestions.sql
apply public_signup.sql
apply delete_account.sql
apply visitor_stats.sql
apply event_planner.sql
apply private_camp_spots.sql
# idempotent second run
apply private_camp_spots.sql

"${PSQL[@]}" -f "$ROOT/tools/test-private-camp-spots-rls.sql"
echo "private_camp_spots SQL tests passed"
