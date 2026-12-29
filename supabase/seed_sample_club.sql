-- TK Adventure Co.: the sample "TK Test Jeep Club" is retired.
-- Do not run an insert for that club. Re-running this file does not recreate it.
--
-- If the sample club is still in the live database, delete it with:
--
--   delete from public.clubs
--    where id = 'c1b2c3d4-0001-4b00-8000-00000000c001'
--       or (is_sample and name = 'TK Test Jeep Club');
--
-- club_members, club_activities, and notifications rows for that club cascade.

select 1 as sample_club_seed_retired;
