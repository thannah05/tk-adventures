-- RLS and delete_my_account checks for event_planner.sql. Run as postgres after the migration.
\set ON_ERROR_STOP on

-- ---------------------------------------------------------------- seed users / club
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'officer@example.test', '{"display_name":"Club Officer","username":"officer"}'),
  ('22222222-2222-2222-2222-222222222222', 'member@example.test', '{"display_name":"Club Member","username":"member"}'),
  ('33333333-3333-3333-3333-333333333333', 'guest@example.test', '{"display_name":"Guest Rider","username":"guest"}'),
  ('44444444-4444-4444-4444-444444444444', 'outsider@example.test', '{"display_name":"Outsider","username":"outsider"}');

insert into public.clubs (id, name, status) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sierra Trail Club', 'active');

insert into public.club_members (club_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'president'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'member');

select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
insert into public.user_vehicles (
  id, user_id, nickname, year, make, model, lift_height, tire_size,
  locker_front, locker_rear, skid_plates, winch
) values (
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  '22222222-2222-2222-2222-222222222222',
  'Trail Rig', 2018, 'Jeep', 'Wrangler', '2 in', '35',
  true, true, true, true
);
select set_config('request.jwt.claim.sub', '', false);

-- helper: become a role + uid
create or replace function pg_temp.as_user(p_role text, p_uid uuid)
returns void language plpgsql as $$
begin
  execute format('set local role %I', p_role);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
end;
$$;

-- ---------------------------------------------------------------- officer creates a public club event
begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
insert into public.club_activities (
  id, club_id, title, event_date, start_time, destination, trail, state, lat, lon,
  status, created_by, visibility, capacity, nearest_town, place_kind, place_name, place_key,
  gmrs_channel, difficulty
) values (
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'Rubicon trip', date '2027-04-02', time '08:00',
  'The Rubicon Trail', 'The Rubicon Trail', 'CA', 38.982355, -120.314666,
  'published', '11111111-1111-1111-1111-111111111111',
  'public', 8, 'Tahoma', 'boh', 'The Rubicon Trail', 'boh:rubicon-trail-ca',
  '16', 'extreme'
);
commit;

-- ---------------------------------------------------------------- signed-out visitor sees the public event
begin;
select pg_temp.as_user('anon', null);
do $$
declare n integer;
begin
  select count(*) into n from public.club_activities where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  if n <> 1 then
    raise exception 'anon should see the published public club event, got %', n;
  end if;
end $$;
commit;

-- ---------------------------------------------------------------- member can RSVP; outsider cannot see club-only later
begin;
select pg_temp.as_user('authenticated', '22222222-2222-2222-2222-222222222222');
select public.event_rsvp_join(
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  null
);
do $$
declare n integer; label text;
begin
  select rsvp_count into n from public.club_activities where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  if n <> 1 then raise exception 'rsvp_count should be 1, got %', n; end if;
  select vehicle_label into label from public.club_event_rsvps
   where event_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
     and user_id = '22222222-2222-2222-2222-222222222222';
  if label is null or label not like '%Wrangler%' then
    raise exception 'vehicle snapshot missing, got %', label;
  end if;
end $$;
commit;

-- officer sees attendee list with display name + vehicle
begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
do $$
declare rec record;
begin
  select * into rec from public.event_attendees('cccccccc-cccc-cccc-cccc-cccccccccccc');
  if rec.display_name is distinct from 'Club Member' then
    raise exception 'officer should see member display name, got %', rec.display_name;
  end if;
  if rec.vehicle_label is null then
    raise exception 'officer should see vehicle label';
  end if;
end $$;
commit;

-- member cannot list attendees
begin;
select pg_temp.as_user('authenticated', '22222222-2222-2222-2222-222222222222');
do $$
begin
  begin
    perform public.event_attendees('cccccccc-cccc-cccc-cccc-cccccccccccc');
    raise exception 'member should not list attendees';
  exception when insufficient_privilege then
    null;
  end;
end $$;
commit;

-- ---------------------------------------------------------------- club-only event hidden from anon and outsiders
begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
insert into public.club_activities (
  id, club_id, title, event_date, lat, lon, status, created_by, visibility
) values (
  'dddddddd-dddd-dddd-dddd-dddddddddddd',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'Members only night run', date '2027-04-10', 38.98, -120.31,
  'published', '11111111-1111-1111-1111-111111111111', 'club'
);
commit;

begin;
select pg_temp.as_user('anon', null);
do $$
declare n integer;
begin
  select count(*) into n from public.club_activities where id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  if n <> 0 then raise exception 'anon should not see club-only events'; end if;
end $$;
commit;

begin;
select pg_temp.as_user('authenticated', '44444444-4444-4444-4444-444444444444');
do $$
declare n integer;
begin
  select count(*) into n from public.club_activities where id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  if n <> 0 then raise exception 'outsider should not see club-only events'; end if;
end $$;
commit;

begin;
select pg_temp.as_user('authenticated', '22222222-2222-2222-2222-222222222222');
do $$
declare n integer;
begin
  select count(*) into n from public.club_activities where id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  if n <> 1 then raise exception 'club member should see club-only events'; end if;
end $$;
commit;

-- ---------------------------------------------------------------- private group event is invite-only
begin;
select pg_temp.as_user('authenticated', '33333333-3333-3333-3333-333333333333');
insert into public.club_activities (
  id, club_id, title, event_date, lat, lon, status, created_by, visibility
) values (
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
  null, 'Private Rubicon weekend', date '2027-04-02', 38.982355, -120.314666,
  'published', '33333333-3333-3333-3333-333333333333', 'private'
);
commit;

begin;
select pg_temp.as_user('anon', null);
do $$
declare n integer;
begin
  select count(*) into n from public.club_activities where id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  if n <> 0 then raise exception 'anon should not see private group events'; end if;
end $$;
commit;

begin;
select pg_temp.as_user('authenticated', '44444444-4444-4444-4444-444444444444');
do $$
declare n integer; tok text;
begin
  select count(*) into n from public.club_activities where id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  if n <> 0 then raise exception 'outsider should not see private events without a token'; end if;
end $$;
commit;

-- host can read the share token; outsider cannot
begin;
select pg_temp.as_user('authenticated', '33333333-3333-3333-3333-333333333333');
do $$
declare tok text;
begin
  tok := public.event_share_token('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee');
  if tok is null or char_length(tok) < 16 then
    raise exception 'host should receive a share token';
  end if;
  perform set_config('tk.test_token', tok, true);
end $$;
commit;

begin;
select pg_temp.as_user('authenticated', '44444444-4444-4444-4444-444444444444');
do $$
begin
  begin
    perform public.event_share_token('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee');
    raise exception 'outsider should not read the share token';
  exception when insufficient_privilege then
    null;
  end;
end $$;
commit;

-- token lookup works for anon, then outsider can RSVP with the token
begin;
select pg_temp.as_user('authenticated', '33333333-3333-3333-3333-333333333333');
select set_config('tk.test_token', public.event_share_token('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'), false);
commit;

begin;
select pg_temp.as_user('anon', null);
do $$
declare n integer;
begin
  select count(*) into n
    from public.event_by_share_token(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      current_setting('tk.test_token')
    );
  if n <> 1 then raise exception 'share token should reveal the private event'; end if;
end $$;
commit;

begin;
select pg_temp.as_user('authenticated', '44444444-4444-4444-4444-444444444444');
select public.event_rsvp_join(
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
  null,
  current_setting('tk.test_token')
);
do $$
declare n integer;
begin
  select count(*) into n from public.club_activities where id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  if n <> 1 then raise exception 'RSVP guest should see the private event after joining'; end if;
end $$;
commit;

-- outsider still cannot RSVP to a private event without the token
begin;
select pg_temp.as_user('authenticated', '22222222-2222-2222-2222-222222222222');
do $$
begin
  begin
    perform public.event_rsvp_join('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', null, null);
    raise exception 'join without token should fail';
  exception when insufficient_privilege then
    null;
  when others then
    if sqlerrm not like '%cannot join%' then raise; end if;
  end;
end $$;
commit;

-- group events cannot be made public
begin;
select pg_temp.as_user('authenticated', '33333333-3333-3333-3333-333333333333');
do $$
begin
  begin
    update public.club_activities set visibility = 'public' where id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
    raise exception 'private group event should not become public';
  exception when check_violation then
    null;
  when insufficient_privilege then
    null;
  end;
end $$;
commit;

-- ---------------------------------------------------------------- capacity
begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
update public.club_activities set capacity = 1 where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
commit;

begin;
select pg_temp.as_user('authenticated', '33333333-3333-3333-3333-333333333333');
do $$
begin
  begin
    perform public.event_rsvp_join('cccccccc-cccc-cccc-cccc-cccccccccccc', null, null);
    raise exception 'full event should reject another RSVP';
  exception when others then
    if sqlerrm not like '%full%' then raise; end if;
  end;
end $$;
commit;

-- ---------------------------------------------------------------- delete_my_account still works
begin;
select pg_temp.as_user('authenticated', '22222222-2222-2222-2222-222222222222');
select public.delete_my_account();
commit;

do $$
declare n integer; created uuid;
begin
  select count(*) into n from auth.users where id = '22222222-2222-2222-2222-222222222222';
  if n <> 0 then raise exception 'deleted user should be gone'; end if;
  select count(*) into n from public.club_event_rsvps where user_id = '22222222-2222-2222-2222-222222222222';
  if n <> 0 then raise exception 'RSVPs should cascade away with the account'; end if;
  select count(*) into n from public.club_activities where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  if n <> 1 then raise exception 'club event should stay after a member deletes their account'; end if;
  select rsvp_count into n from public.club_activities where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  if n <> 0 then raise exception 'rsvp_count should drop after the member deletes, got %', n; end if;
end $$;

-- host delete: private event stays, created_by cleared
begin;
select pg_temp.as_user('authenticated', '33333333-3333-3333-3333-333333333333');
select public.delete_my_account();
commit;

do $$
declare n integer; host uuid;
begin
  select created_by into host from public.club_activities where id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  if host is not null then raise exception 'hosted event created_by should be cleared'; end if;
  select count(*) into n from public.club_event_rsvps where event_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  if n <> 1 then raise exception 'remaining guest RSVP should stay, got %', n; end if;
end $$;

select 'all event planner RLS checks passed' as result;
