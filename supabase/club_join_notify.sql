-- TK Adventure Co.: self-join a club, and in-site notifications when a club publishes or updates an event.
-- Run after club_pages.sql. Safe to run more than once (idempotent).
--
-- * club_join(p_club): any signed-in user can join a club as a plain member only.
--   There is no role argument, so nobody can self-assign sponsor or president.
--   Officers still add, promote and remove members with the existing president functions.
-- * public.notifications: one row per recipient. Each user can read and mark only their own.
-- * A security-definer trigger on club_activities writes those rows when an activity is
--   published (insert already published, or a draft flipped to published) and when the
--   date or place of a published activity changes. The author is not notified.
--
-- Email notifications are not sent yet (the site has no domain email). See the hook
-- comment inside tk_notify_club_activity().

-- ---------------------------------------------------------------- self-join
create or replace function public.club_join(p_club uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Sign in to join a club' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clubs where id = p_club) then
    raise exception 'That club was not found';
  end if;
  if exists (select 1 from public.club_members where club_id = p_club and user_id = v_uid) then
    raise exception 'You are already in this club';
  end if;
  insert into public.club_members (club_id, user_id, role) values (p_club, v_uid, 'member');
end;
$$;

revoke all on function public.club_join(uuid) from public, anon, authenticated;
grant execute on function public.club_join(uuid) to authenticated;

-- ---------------------------------------------------------------- notifications
create table if not exists public.notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  kind         text not null,
  title        text not null,
  body         text,
  club_id      uuid references public.clubs (id) on delete cascade,
  activity_id  uuid references public.club_activities (id) on delete cascade,
  read_at      timestamptz,
  created_at   timestamptz not null default now(),
  constraint notifications_kind check (kind in ('activity_published', 'activity_updated')),
  constraint notifications_title_len check (char_length(title) between 1 and 200),
  constraint notifications_body_len check (body is null or char_length(body) <= 500)
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications (user_id) where read_at is null;

alter table public.notifications enable row level security;

drop policy if exists "notifications_select_own" on public.notifications;
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_select_own" on public.notifications for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "notifications_update_own" on public.notifications for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------- activity trigger
create or replace function public.tk_notify_club_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_title text;
  v_body text;
  v_club text;
  v_actor uuid;
begin
  if tg_op = 'INSERT' then
    if new.status is distinct from 'published' then
      return new;
    end if;
    v_kind := 'activity_published';
  elsif new.status = 'published' and old.status is distinct from 'published' then
    v_kind := 'activity_published';
  elsif new.status = 'published' and old.status = 'published' and (
       new.event_date     is distinct from old.event_date
    or new.start_time     is distinct from old.start_time
    or new.meeting_point  is distinct from old.meeting_point
    or new.destination    is distinct from old.destination
    or new.trail          is distinct from old.trail
    or new.title          is distinct from old.title
  ) then
    v_kind := 'activity_updated';
  else
    return new;
  end if;

  select name into v_club from public.clubs where id = new.club_id;
  v_actor := coalesce((select auth.uid()), new.created_by);

  if v_kind = 'activity_published' then
    v_title := left(coalesce(v_club, 'A club') || ' posted: ' || new.title, 200);
  else
    v_title := left(coalesce(v_club, 'A club') || ' updated: ' || new.title, 200);
  end if;

  v_body := to_char(new.event_date, 'Dy, Mon FMDD, YYYY');
  if new.start_time is not null then
    v_body := v_body || ' · ' || ltrim(to_char(new.start_time, 'HH12:MI AM'));
  end if;
  if new.meeting_point is not null then
    v_body := v_body || ' · Meet: ' || new.meeting_point;
  end if;
  v_body := left(v_body, 500);

  insert into public.notifications (user_id, kind, title, body, club_id, activity_id)
  select m.user_id, v_kind, v_title, v_body, new.club_id, new.id
    from public.club_members m
   where m.club_id = new.club_id
     and (v_actor is null or m.user_id is distinct from v_actor);

  -- Email hook (not built yet: the site has no domain email). After the in-site
  -- rows above are inserted, a later change can enqueue outgoing mail for the
  -- same recipients (for example an email_outbox table, or an Edge Function)
  -- instead of sending from this trigger.

  return new;
end;
$$;

drop trigger if exists tk_notify_club_activity_ins on public.club_activities;
create trigger tk_notify_club_activity_ins
  after insert on public.club_activities
  for each row execute function public.tk_notify_club_activity();

drop trigger if exists tk_notify_club_activity_upd on public.club_activities;
create trigger tk_notify_club_activity_upd
  after update on public.club_activities
  for each row execute function public.tk_notify_club_activity();
