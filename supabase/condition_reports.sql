-- TK Adventure Co.: trail & park condition reports (#17).
-- Dated user condition reports (Muddy, Dry, Snow, Washout / closed, Crowded)
-- with 14-day auto-expiry, master moderation, and anonymization on account delete.
-- Apply after schema.sql, account_types.sql, trail_ratings.sql, and trip_builder.sql.
-- Safe to run more than once.
-- Do not apply from the app. The site owner applies this file after review.

-- ---------------------------------------------------------------- table
create table if not exists public.condition_reports (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid references auth.users (id) on delete set null,
  place_key      text not null,
  place_name     text not null,
  condition      text not null,
  note           text,
  reporter_name  text,
  status         text not null default 'visible',
  moderated_by   uuid references auth.users (id) on delete set null,
  moderated_at   timestamptz,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null default (now() + interval '14 days'),
  constraint condition_reports_place_key_len check (char_length(place_key) between 1 and 200),
  constraint condition_reports_place_name_len check (char_length(place_name) between 1 and 160),
  constraint condition_reports_condition_chk check (condition in ('muddy', 'dry', 'snow', 'washout', 'crowded')),
  constraint condition_reports_note_len check (note is null or char_length(note) <= 300),
  constraint condition_reports_reporter_len check (reporter_name is null or char_length(reporter_name) <= 80),
  constraint condition_reports_status_chk check (status in ('visible', 'hidden'))
);

create index if not exists condition_reports_place_active_idx
  on public.condition_reports (place_key, created_at desc)
  where status = 'visible';

create index if not exists condition_reports_user_idx
  on public.condition_reports (user_id, created_at desc);

-- ---------------------------------------------------------------- write guard
create or replace function public.tk_condition_reports_before_write()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  if v_uid is null then
    if current_user not in ('authenticated', 'anon') then
      new.place_name := btrim(new.place_name);
      new.note := nullif(btrim(coalesce(new.note, '')), '');
      new.reporter_name := nullif(btrim(coalesce(new.reporter_name, '')), '');
      return new;
    end if;
    raise exception 'Sign in to post a condition report.' using errcode = '28000';
  end if;

  if tg_op = 'INSERT' then
    new.user_id := v_uid;
    new.status := 'visible';
    new.moderated_by := null;
    new.moderated_at := null;
    new.created_at := now();
    new.expires_at := now() + interval '14 days';

    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 81));
    select count(*) into v_count
      from public.condition_reports r
     where r.user_id = v_uid
       and r.created_at > now() - interval '1 day';
    if v_count >= 20 then
      raise exception 'You can post up to 20 condition reports per day. Try again tomorrow.' using errcode = 'P0001';
    end if;
  else
    new.user_id := old.user_id;
    new.place_key := old.place_key;
    new.created_at := old.created_at;
    new.expires_at := old.expires_at;
    if not (select public.tk_is_master()) then
      new.status := old.status;
      new.moderated_by := old.moderated_by;
      new.moderated_at := old.moderated_at;
    end if;
  end if;

  new.place_name := btrim(new.place_name);
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.reporter_name := nullif(btrim(coalesce(new.reporter_name, '')), '');
  return new;
end;
$$;

drop trigger if exists condition_reports_before_write on public.condition_reports;
create trigger condition_reports_before_write
  before insert or update on public.condition_reports
  for each row execute function public.tk_condition_reports_before_write();

-- ---------------------------------------------------------------- RLS & grants
alter table public.condition_reports enable row level security;

revoke all privileges on table public.condition_reports from public, anon, authenticated;
grant select, insert, update, delete on table public.condition_reports to authenticated;
grant all on table public.condition_reports to service_role;

drop policy if exists condition_reports_select_own_or_master on public.condition_reports;
create policy condition_reports_select_own_or_master on public.condition_reports
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));

drop policy if exists condition_reports_insert_own on public.condition_reports;
create policy condition_reports_insert_own on public.condition_reports
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'visible');

drop policy if exists condition_reports_update_own_or_master on public.condition_reports;
create policy condition_reports_update_own_or_master on public.condition_reports
  for update to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()))
  with check (user_id = (select auth.uid()) or (select public.tk_is_master()));

drop policy if exists condition_reports_delete_own_or_master on public.condition_reports;
create policy condition_reports_delete_own_or_master on public.condition_reports
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.tk_is_master()));

comment on table public.condition_reports is
  'Dated trail and park condition reports. Auto-expire after 14 days; anonymized on account delete.';

-- ---------------------------------------------------------------- RPCs
-- Public read of active, non-expired, visible reports for a place. Does not expose user_id.
create or replace function public.condition_reports_for_place(p_place_key text)
returns table (
  id             uuid,
  condition      text,
  note           text,
  reporter_name  text,
  created_at     timestamptz,
  expires_at     timestamptz,
  is_mine        boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id,
         r.condition,
         r.note,
         r.reporter_name,
         r.created_at,
         r.expires_at,
         (r.user_id is not null and r.user_id = (select auth.uid())) as is_mine
    from public.condition_reports r
   where r.place_key = p_place_key
     and r.status = 'visible'
     and r.expires_at > now()
   order by r.created_at desc
   limit 15;
$$;

revoke all on function public.condition_reports_for_place(text) from public;
grant execute on function public.condition_reports_for_place(text) to anon, authenticated, service_role;

create or replace function public.tk_admin_list_condition_reports()
returns table (
  id             uuid,
  place_key      text,
  place_name     text,
  condition      text,
  note           text,
  reporter_name  text,
  status         text,
  created_at     timestamptz,
  expires_at     timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.tk_is_master()) then
    raise exception 'Only the master account can review condition reports.' using errcode = '42501';
  end if;
  return query
    select r.id, r.place_key, r.place_name, r.condition, r.note, r.reporter_name,
           r.status, r.created_at, r.expires_at
      from public.condition_reports r
     order by r.created_at desc
     limit 200;
end;
$$;

revoke all on function public.tk_admin_list_condition_reports() from public, anon;
grant execute on function public.tk_admin_list_condition_reports() to authenticated, service_role;

create or replace function public.tk_admin_set_condition_report_status(
  p_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select public.tk_is_master()) then
    raise exception 'Only the master account can moderate condition reports.' using errcode = '42501';
  end if;
  if p_status = 'delete' then
    delete from public.condition_reports where id = p_id;
    if not found then
      raise exception 'Condition report not found.' using errcode = 'P0002';
    end if;
    return jsonb_build_object('id', p_id, 'status', 'deleted');
  end if;
  if p_status not in ('visible', 'hidden') then
    raise exception 'Status must be visible, hidden, or delete.' using errcode = '22023';
  end if;
  update public.condition_reports
     set status = p_status,
         moderated_by = (select auth.uid()),
         moderated_at = now()
   where id = p_id;
  if not found then
    raise exception 'Condition report not found.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', p_id, 'status', p_status);
end;
$$;

revoke all on function public.tk_admin_set_condition_report_status(uuid, text) from public, anon;
grant execute on function public.tk_admin_set_condition_report_status(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------- delete_my_account()
-- Based on live definition (2026-12-31) with condition_reports anonymized.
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
  update public.condition_reports
     set user_id = null,
         reporter_name = null
   where user_id = v_uid;

  -- RSVP rows are private and cascade from auth.users. Delete them first so
  -- rsvp_count triggers run while the event rows still exist.
  delete from public.club_event_rsvps where user_id = v_uid;

  -- Private camp spots belong only to this account.
  delete from public.private_camp_spots where user_id = v_uid;

  -- Saved trips and their stops belong only to this account.
  delete from public.trips where user_id = v_uid;

  delete from auth.users where id = v_uid;
  if not found then
    raise exception 'That account could not be deleted.' using errcode = 'P0002';
  end if;

  return jsonb_build_object('deleted', true);
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
