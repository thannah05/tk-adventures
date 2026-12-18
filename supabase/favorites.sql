-- TK Adventure Co. V2 Phase 2: saved map favorites (state-by-state).
-- Replaces the "Saved itineraries" feature in the UI. The empty public.itineraries
-- table is intentionally left dormant (not dropped).
-- Safe to re-run.

create table if not exists public.favorites (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  item_key    text not null,
  category    text not null,
  name        text not null,
  lat         double precision not null,
  lon         double precision not null,
  state       text,
  city        text,
  snapshot    jsonb not null default '{}'::jsonb,
  note        text,
  created_at  timestamptz not null default now(),
  constraint favorites_user_item_key unique (user_id, item_key),
  constraint favorites_item_key_len check (char_length(item_key) between 1 and 300),
  constraint favorites_name_len check (char_length(name) between 1 and 300),
  constraint favorites_state_code check (state is null or state ~ '^[A-Z]{2}$'),
  constraint favorites_lat_range check (lat between -90 and 90),
  constraint favorites_lon_range check (lon between -180 and 180),
  constraint favorites_snapshot_size check (pg_column_size(snapshot) <= 20000)
);

-- Grouped list query: where user_id = ? order by state, name. Also covers the
-- user_id foreign key (leading column) for cascades.
create index if not exists favorites_user_state_name_idx on public.favorites (user_id, state, name);

alter table public.favorites enable row level security;

drop policy if exists "favorites_select_own" on public.favorites;
drop policy if exists "favorites_insert_own" on public.favorites;
drop policy if exists "favorites_update_own" on public.favorites;
drop policy if exists "favorites_delete_own" on public.favorites;
create policy "favorites_select_own" on public.favorites for select to authenticated using ((select auth.uid()) = user_id);
create policy "favorites_insert_own" on public.favorites for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "favorites_update_own" on public.favorites for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "favorites_delete_own" on public.favorites for delete to authenticated using ((select auth.uid()) = user_id);

-- Signed-out visitors (anon role) get no table access at all.
revoke all on public.favorites from anon;
grant select, insert, update, delete on public.favorites to authenticated;
