-- TK Adventure Co.: ONE TEST-ONLY sample club, so the club logins can be tried end to end.
-- Run after clubs.sql and seed_test_users.sql. Idempotent.
--
-- !!  "TK Test Jeep Club" and its activities are SAMPLE DATA, not a real club or real events.
-- !!  Delete it before real clubs go live: delete from public.clubs where is_sample;
--
--   Tyler Jeep  (tylerjeep)  president   - can plan and edit activities, manage members
--   Darin B     (darinb)     sponsor     - can plan and edit activities
--   Kim Ugh     (kimugh)     member      - can see the club but cannot plan activities
--   (Brian Guitar, Krys Overland, Keila B are not in the club at all)

insert into public.clubs (id, name, description, home_base, website_url, is_sample)
values (
  'c1b2c3d4-0001-4b00-8000-00000000c001',
  'TK Test Jeep Club',
  'SAMPLE DATA: a made-up club used to test club logins on TK Adventure Co. It is not a real club.',
  'Sample location (not a real meeting place)',
  null,
  true
)
on conflict (id) do update
  set name = excluded.name, description = excluded.description, home_base = excluded.home_base, is_sample = true;

insert into public.club_members (club_id, user_id, role)
select 'c1b2c3d4-0001-4b00-8000-00000000c001', u.id, v.role
  from (values
    ('tylerjeep@tkadventures.test', 'president'),
    ('darinb@tkadventures.test',    'sponsor'),
    ('kimugh@tkadventures.test',    'member')
  ) as v(email, role)
  join auth.users u on u.email = v.email
on conflict (club_id, user_id) do update set role = excluded.role;

insert into public.club_activities
  (id, club_id, title, event_date, start_time, meeting_point, destination, trail, difficulty, description, status, is_sample, created_by)
select a.id, 'c1b2c3d4-0001-4b00-8000-00000000c001', a.title, a.event_date, a.start_time, a.meeting_point, a.destination, a.trail, a.difficulty, a.description, 'published', true, u.id
  from (values
    ('d1b2c3d4-0001-4c00-8000-00000000d001'::uuid, 'SAMPLE: Monthly club meetup',        date '2027-01-23', time '10:00', 'Sample meeting point (not a real place)', 'Sample destination', null,               null,       'SAMPLE DATA for testing club logins. Not a real event.'),
    ('d1b2c3d4-0002-4c00-8000-00000000d002'::uuid, 'SAMPLE: Beginner trail run',          date '2027-02-13', time '09:00', 'Sample trailhead (not a real place)',    'Sample destination', 'Sample trail',    'easy',     'SAMPLE DATA for testing club logins. Not a real event.')
  ) as a(id, title, event_date, start_time, meeting_point, destination, trail, difficulty, description)
  join auth.users u on u.email = 'tylerjeep@tkadventures.test'
on conflict (id) do nothing;
