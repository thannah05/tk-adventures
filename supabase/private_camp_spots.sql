-- TK Adventure Co.: private camp spots for premium members.
-- Apply after schema.sql, account_types.sql, saved_areas.sql, delete_account.sql,
-- visitor_stats.sql, and event_planner.sql. Safe to run more than once.
-- Do not apply from the app. The site owner applies this file after review.
-- Do not apply this file to the live TKA database from CI or from a coding agent.
--
-- Access
--   Only the owner can read, insert, update, or delete a row (auth.uid() = user_id).
--   Insert and update also require premium: profiles.premium, or account_type
--   master / club (same plan rule as saved areas).
--   If premium later lapses, the owner can still read and delete their spots.
--   They cannot insert or update until premium is restored.
--   Other users, signed-out visitors, and the master account cannot read
--   someone else's spots. There is no master moderation policy on this table.
--   Visitor stats do not record camp-spot events.
--
-- Account deletion
--   user_id references auth.users ON DELETE CASCADE.
--   delete_my_account() is redefined from the live event_planner.sql body and
--   also deletes the caller's private camp spots before the auth.users row.

-- ---------------------------------------------------------------- table
create table if not exists public.private_camp_spots (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  name                text not null,
  notes               text,
  spot_type           text not null default 'dispersed',
  rating              smallint,
  tag_shade           boolean not null default false,
  tag_water           boolean not null default false,
  tag_cell            boolean not null default false,
  tag_fits_trailer    boolean not null default false,
  max_rig_length_ft   numeric(6,1),
  visited_on          date,
  lat                 double precision not null,
  lon                 double precision not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint private_camp_spots_name_len check (char_length(name) between 1 and 80),
  constraint private_camp_spots_notes_len check (notes is null or char_length(notes) <= 500),
  constraint private_camp_spots_type check (spot_type in ('dispersed', 'established', 'boondocking', 'other')),
  constraint private_camp_spots_rating check (rating is null or rating between 1 and 10),
  constraint private_camp_spots_rig check (max_rig_length_ft is null or (max_rig_length_ft > 0 and max_rig_length_ft <= 80)),
  constraint private_camp_spots_lat check (lat between 17.5 and 72.5),
  constraint private_camp_spots_lon check (lon between -180 and -64.5)
);

create index if not exists private_camp_spots_user_idx
  on public.private_camp_spots (user_id, updated_at desc);

drop trigger if exists private_camp_spots_set_updated_at on public.private_camp_spots;
create trigger private_camp_spots_set_updated_at
  before update on public.private_camp_spots
  for each row execute function public.tk_set_updated_at();

-- ---------------------------------------------------------------- premium helper (own profile only)
-- Reads the caller's profile. SECURITY INVOKER is enough because profiles RLS
-- already lets a signed-in user read their own row. Empty search_path.
create or replace function public.tk_caller_has_premium()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = (select auth.uid())
       and (p.premium or p.account_type in ('master', 'club'))
  );
$$;
revoke all on function public.tk_caller_has_premium() from public, anon;
grant execute on function public.tk_caller_has_premium() to authenticated, service_role;

-- ---------------------------------------------------------------- write guard
create or replace function public.tk_private_camp_spots_before_write()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    -- SQL editor / service role / migrations
    if current_user not in ('authenticated', 'anon') then
      new.name := btrim(new.name);
      new.notes := nullif(btrim(coalesce(new.notes, '')), '');
      return new;
    end if;
    raise exception 'Sign in to save a camp spot.' using errcode = '28000';
  end if;

  if tg_op = 'INSERT' then
    new.user_id := v_uid;
  else
    if old.user_id is distinct from v_uid then
      raise exception 'You can only change your own camp spots.' using errcode = '42501';
    end if;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;

  if not public.tk_caller_has_premium() then
    raise exception 'Private camp spots are a premium feature.' using errcode = '42501';
  end if;

  new.name := btrim(new.name);
  new.notes := nullif(btrim(coalesce(new.notes, '')), '');
  return new;
end;
$$;
revoke all on function public.tk_private_camp_spots_before_write() from public, anon, authenticated;

drop trigger if exists private_camp_spots_before_write on public.private_camp_spots;
create trigger private_camp_spots_before_write
  before insert or update on public.private_camp_spots
  for each row execute function public.tk_private_camp_spots_before_write();

-- ---------------------------------------------------------------- RLS
alter table public.private_camp_spots enable row level security;

drop policy if exists "private_camp_spots_select_own" on public.private_camp_spots;
drop policy if exists "private_camp_spots_insert_own_premium" on public.private_camp_spots;
drop policy if exists "private_camp_spots_update_own_premium" on public.private_camp_spots;
drop policy if exists "private_camp_spots_delete_own" on public.private_camp_spots;

-- Owner can always read their spots, including after premium lapses.
create policy "private_camp_spots_select_own" on public.private_camp_spots
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- New spots require the owner and a current premium plan.
create policy "private_camp_spots_insert_own_premium" on public.private_camp_spots
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and (select public.tk_caller_has_premium())
  );

-- Edits require the owner and a current premium plan.
create policy "private_camp_spots_update_own_premium" on public.private_camp_spots
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (select public.tk_caller_has_premium())
  );

-- Owner can delete their spots even if premium has lapsed.
create policy "private_camp_spots_delete_own" on public.private_camp_spots
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.private_camp_spots from public, anon;
grant select, insert, update, delete on public.private_camp_spots to authenticated;

comment on table public.private_camp_spots is
  'Premium members'' private camp spots. Visible only to the owner. Master moderation does not list these rows.';

-- ---------------------------------------------------------------- delete_my_account()
-- Copied from supabase/event_planner.sql (current live definition) with one added step:
-- delete the caller's private camp spots. All other live behavior is unchanged:
-- last-master guard, club president handoff, anonymize ratings and pin suggestions,
-- delete RSVPs, no storage.objects deletes.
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
  'Deletes the signed-in account and private data. Ratings and suggested pins stay with the user reference cleared. Event RSVPs and private camp spots are removed; hosted events stay with created_by cleared.';
