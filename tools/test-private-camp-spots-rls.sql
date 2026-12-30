-- RLS and delete_my_account checks for private_camp_spots.sql.
-- Run as postgres after the full schema and private_camp_spots.sql.
\set ON_ERROR_STOP on

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'premium@example.test', '{"display_name":"Premium Owner","username":"premiumowner"}'),
  ('22222222-2222-2222-2222-222222222222', 'other@example.test', '{"display_name":"Other Member","username":"othermember"}'),
  ('33333333-3333-3333-3333-333333333333', 'free@example.test', '{"display_name":"Free Member","username":"freemember"}'),
  ('44444444-4444-4444-4444-444444444444', 'master@example.test', '{"display_name":"Master Owner","username":"masterowner"}'),
  ('55555555-5555-5555-5555-555555555555', 'club@example.test', '{"display_name":"Club Member","username":"clubmember"}');

update public.profiles set premium = true, premium_source = 'master' where id = '11111111-1111-1111-1111-111111111111';
update public.profiles set premium = true, premium_source = 'master' where id = '22222222-2222-2222-2222-222222222222';
update public.profiles set account_type = 'master' where id = '44444444-4444-4444-4444-444444444444';
update public.profiles set account_type = 'club' where id = '55555555-5555-5555-5555-555555555555';

create or replace function pg_temp.as_user(p_role text, p_uid uuid)
returns void language plpgsql as $$
begin
  execute format('set local role %I', p_role);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
end;
$$;

-- ---------------------------------------------------------------- premium owner can insert and read
begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
insert into public.private_camp_spots (
  id, user_id, name, notes, spot_type, rating, tag_shade, tag_water, tag_cell, tag_fits_trailer,
  max_rig_length_ft, visited_on, lat, lon
) values (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '11111111-1111-1111-1111-111111111111',
  'Hidden bench', 'Quiet pull-off', 'dispersed', 8, true, true, false, true,
  24, date '2026-09-12', 38.5733, -109.5498
);
do $$
declare n integer; nm text;
begin
  select count(*), min(name) into n, nm from public.private_camp_spots;
  if n <> 1 or nm <> 'Hidden bench' then
    raise exception 'premium owner should read own spot, got % / %', n, nm;
  end if;
end $$;
update public.private_camp_spots
   set notes = 'Updated notes', rating = 9
 where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$
declare n text; r smallint;
begin
  select notes, rating into n, r from public.private_camp_spots where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if n <> 'Updated notes' or r <> 9 then
    raise exception 'premium owner should update own spot';
  end if;
end $$;
commit;

-- ---------------------------------------------------------------- other premium user cannot read or change it
begin;
select pg_temp.as_user('authenticated', '22222222-2222-2222-2222-222222222222');
do $$
declare n integer;
begin
  select count(*) into n from public.private_camp_spots;
  if n <> 0 then
    raise exception 'other user should not read someone else''s camp spots, got %', n;
  end if;
end $$;
update public.private_camp_spots set name = 'Stolen' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
delete from public.private_camp_spots where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
commit;

begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
do $$
declare nm text;
begin
  select name into nm from public.private_camp_spots where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if nm is distinct from 'Hidden bench' then
    raise exception 'other user must not update or delete the owner spot, got %', nm;
  end if;
end $$;
commit;

-- ---------------------------------------------------------------- anon cannot read
begin;
select pg_temp.as_user('anon', null);
do $$
declare n integer;
begin
  begin
    select count(*) into n from public.private_camp_spots;
    if n <> 0 then
      raise exception 'anon should not read camp spots, got %', n;
    end if;
  exception
    when insufficient_privilege then
      null; -- table grant revoked from anon
  end;
end $$;
commit;

-- ---------------------------------------------------------------- free user cannot insert
begin;
select pg_temp.as_user('authenticated', '33333333-3333-3333-3333-333333333333');
do $$
begin
  insert into public.private_camp_spots (user_id, name, spot_type, lat, lon)
  values ('33333333-3333-3333-3333-333333333333', 'Free spot', 'other', 39.1, -120.0);
  raise exception 'non-premium insert should have failed';
exception
  when insufficient_privilege then
    null;
  when others then
    if sqlerrm not like '%premium%' and sqlstate <> '42501' then
      raise;
    end if;
end $$;
do $$
declare n integer;
begin
  select count(*) into n from public.private_camp_spots;
  if n <> 0 then
    raise exception 'free user should not see any camp spots, got %', n;
  end if;
end $$;
commit;

-- ---------------------------------------------------------------- master cannot read another user's spots
begin;
select pg_temp.as_user('authenticated', '44444444-4444-4444-4444-444444444444');
do $$
declare n integer;
begin
  select count(*) into n from public.private_camp_spots;
  if n <> 0 then
    raise exception 'master should not read another user''s private camp spots, got %', n;
  end if;
end $$;
commit;

-- ---------------------------------------------------------------- club accounts count as premium for insert
begin;
select pg_temp.as_user('authenticated', '55555555-5555-5555-5555-555555555555');
insert into public.private_camp_spots (user_id, name, spot_type, lat, lon)
values ('55555555-5555-5555-5555-555555555555', 'Club pull-off', 'boondocking', 37.2, -113.0);
do $$
declare n integer;
begin
  select count(*) into n from public.private_camp_spots;
  if n <> 1 then
    raise exception 'club account should insert a private camp spot, got %', n;
  end if;
end $$;
commit;

-- ---------------------------------------------------------------- premium lapse: owner can still read and delete, not update
update public.profiles set premium = false, premium_source = null
 where id = '11111111-1111-1111-1111-111111111111';

begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
do $$
declare n integer;
begin
  select count(*) into n from public.private_camp_spots;
  if n <> 1 then
    raise exception 'owner should still read spots after premium lapses, got %', n;
  end if;
end $$;
do $$
begin
  update public.private_camp_spots set name = 'Should fail' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  if exists (select 1 from public.private_camp_spots where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and name = 'Should fail') then
    raise exception 'lapsed owner should not update a camp spot';
  end if;
exception
  when insufficient_privilege then
    null;
  when others then
    if sqlerrm not like '%premium%' and sqlstate <> '42501' then
      raise;
    end if;
end $$;
commit;

begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
delete from public.private_camp_spots where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
do $$
declare n integer;
begin
  select count(*) into n from public.private_camp_spots;
  if n <> 0 then
    raise exception 'owner should still delete spots after premium lapses, got %', n;
  end if;
end $$;
commit;

-- restore premium and recreate the spot so delete_my_account can remove it
update public.profiles set premium = true, premium_source = 'master'
 where id = '11111111-1111-1111-1111-111111111111';
begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
insert into public.private_camp_spots (
  id, user_id, name, notes, spot_type, rating, lat, lon
) values (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '11111111-1111-1111-1111-111111111111',
  'Hidden bench', 'Updated notes', 'dispersed', 9, 38.5733, -109.5498
);
commit;

-- ---------------------------------------------------------------- delete_my_account removes camp spots and keeps live behavior
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
insert into public.user_vehicles (
  id, user_id, nickname, year, make, model, lift_height, tire_size,
  locker_front, locker_rear, skid_plates, winch
) values (
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  '11111111-1111-1111-1111-111111111111',
  'Trail Rig', 2018, 'Jeep', 'Wrangler', '2 in', '35',
  true, true, true, true
);
insert into public.trail_ratings (trail_key, trail_name, rating, vehicle_id, driven_on)
values ('test-trail', 'Test Trail', 7, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', current_date);
select set_config('request.jwt.claim.sub', '', false);

begin;
select pg_temp.as_user('authenticated', '11111111-1111-1111-1111-111111111111');
select public.delete_my_account();
commit;

do $$
declare n integer; leftover integer; rating_user uuid;
begin
  select count(*) into n from auth.users where id = '11111111-1111-1111-1111-111111111111';
  if n <> 0 then
    raise exception 'delete_my_account should remove the auth user';
  end if;
  select count(*) into leftover from public.private_camp_spots
   where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
      or user_id = '11111111-1111-1111-1111-111111111111';
  if leftover <> 0 then
    raise exception 'delete_my_account should remove private camp spots, leftover %', leftover;
  end if;
  select user_id into rating_user from public.trail_ratings where trail_key = 'test-trail';
  if rating_user is not null then
    raise exception 'delete_my_account should anonymize trail ratings';
  end if;
  if not exists (select 1 from public.trail_ratings where trail_key = 'test-trail' and rating = 7) then
    raise exception 'anonymized trail rating should stay';
  end if;
  -- Other users' spots remain.
  if not exists (select 1 from public.private_camp_spots where name = 'Club pull-off') then
    raise exception 'delete_my_account must not remove another user''s camp spots';
  end if;
end $$;

-- last-master guard still applies
begin;
select pg_temp.as_user('authenticated', '44444444-4444-4444-4444-444444444444');
do $$
begin
  perform public.delete_my_account();
  raise exception 'last master delete should have failed';
exception
  when others then
    if sqlerrm not like '%last master%' then
      raise;
    end if;
end $$;
commit;

do $$
begin
  if not exists (select 1 from auth.users where id = '44444444-4444-4444-4444-444444444444') then
    raise exception 'last master account must remain';
  end if;
end $$;

-- function body still has the live RSVP delete and still does not touch storage.objects
do $$
declare def text;
begin
  def := pg_get_functiondef('public.delete_my_account()'::regprocedure);
  if def not like '%club_event_rsvps%' then
    raise exception 'delete_my_account lost RSVP cleanup';
  end if;
  if def like '%storage.objects%' then
    raise exception 'delete_my_account must not delete storage.objects';
  end if;
  if def not like '%private_camp_spots%' then
    raise exception 'delete_my_account should delete private camp spots';
  end if;
  if def not like '%place_suggestions%' or def not like '%trail_ratings%' then
    raise exception 'delete_my_account lost rating/pin anonymize steps';
  end if;
end $$;
