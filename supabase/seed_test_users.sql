-- TK Adventure Co.: TEST-ONLY accounts for friends-and-family testing.
--
--   Kim Ugh        kimugh@tkadventures.test
--   Krys Overland  krysoverland@tkadventures.test
--   Brian Guitar   brianguitar@tkadventures.test
--   Tyler Jeep     tylerjeep@tkadventures.test
--   Darin B        darinb@tkadventures.test
--   Keila B        keilab@tkadventures.test
--
-- The shared password is NOT stored in this file. Supply it at run time:
--
--   SQL editor:
--     select set_config('tk.seed_password', 'REPLACE_WITH_A_STRONG_PASSWORD', false);
--     -- then run the rest of this file in the same session
--
--   psql / supabase/apply.sh:
--     export SEED_TEST_PASSWORD='...'   # never commit this
--     supabase/apply.sh uses SEED_TEST_PASSWORD and never writes it to disk
--
-- Rotate any password that was previously committed. Git history still contains
-- the old value; treat those accounts as compromised until the passwords change.
--
-- Run schema.sql first. Idempotent: running again resets the password, re-confirms
-- the email and refreshes the profile name, without creating duplicates.
-- Follows the current Supabase guidance for SQL seeding: instance_id is the zero UUID,
-- aud/role are 'authenticated', every token column is '' (never NULL, or GoTrue fails
-- with "converting NULL to string"), and each user gets a matching email row in
-- auth.identities with provider_id = the user id as text.

do $$
declare
  u record;
  v_id uuid;
  v_password text := nullif(current_setting('tk.seed_password', true), '');
begin
  if v_password is null or v_password in ('REPLACE_WITH_A_STRONG_PASSWORD', 'CHANGE_ME') then
    raise exception 'Set tk.seed_password before seeding test users. Do not put the password in this file.';
  end if;
  if char_length(v_password) < 12 then
    raise exception 'tk.seed_password must be at least 12 characters.';
  end if;

  for u in
    select * from (values
      ('a1b2c3d4-0001-4a00-8000-000000000001'::uuid, 'kimugh',        'Kim Ugh',        'kimugh@tkadventures.test'),
      ('a1b2c3d4-0002-4a00-8000-000000000002'::uuid, 'krysoverland',  'Krys Overland',  'krysoverland@tkadventures.test'),
      ('a1b2c3d4-0003-4a00-8000-000000000003'::uuid, 'brianguitar',   'Brian Guitar',   'brianguitar@tkadventures.test'),
      ('a1b2c3d4-0004-4a00-8000-000000000004'::uuid, 'tylerjeep',     'Tyler Jeep',     'tylerjeep@tkadventures.test'),
      ('a1b2c3d4-0005-4a00-8000-000000000005'::uuid, 'darinb',        'Darin B',        'darinb@tkadventures.test'),
      ('a1b2c3d4-0006-4a00-8000-000000000006'::uuid, 'keilab',        'Keila B',        'keilab@tkadventures.test')
    ) as t(id, username, display_name, email)
  loop
    select id into v_id from auth.users where email = u.email;

    if v_id is null then
      v_id := u.id;
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        email_change_token_current, phone_change, phone_change_token, reauthentication_token
      ) values (
        '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', u.email,
        extensions.crypt(v_password, extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('username', u.username, 'display_name', u.display_name, 'email_verified', true),
        now(), now(),
        '', '', '', '', '', '', '', ''
      );
    else
      update auth.users
         set encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf')),
             email_confirmed_at = coalesce(email_confirmed_at, now()),
             raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
               || jsonb_build_object('username', u.username, 'display_name', u.display_name),
             updated_at = now()
       where id = v_id;
    end if;

    if not exists (select 1 from auth.identities where user_id = v_id and provider = 'email') then
      insert into auth.identities (
        id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at
      ) values (
        gen_random_uuid(), v_id, 'email', v_id::text,
        jsonb_build_object('sub', v_id::text, 'email', u.email, 'email_verified', true, 'phone_verified', false),
        now(), now(), now()
      );
    end if;

    insert into public.profiles (id, username, display_name)
    values (v_id, u.username, u.display_name)
    on conflict (id) do update
      set username = excluded.username,
          display_name = excluded.display_name;
  end loop;

  -- Modest sample rigs and preferences for Darin B and Keila B.
  -- insert ... on conflict do nothing, so a later re-run will not overwrite edits.
  insert into public.rigs (user_id, make, model, year, lift, tire_size, notes)
  values
    ('a1b2c3d4-0005-4a00-8000-000000000005'::uuid, 'Toyota', 'Tacoma', 2019, '2 in', '33s', 'Sample test data for Darin B.'),
    ('a1b2c3d4-0006-4a00-8000-000000000006'::uuid, 'Subaru', 'Outback', 2021, null, 'All-terrain', 'Sample test data for Keila B.')
  on conflict (user_id) do nothing;

  insert into public.preferences (user_id, activities)
  values
    ('a1b2c3d4-0005-4a00-8000-000000000005'::uuid, array['offroad', 'camping']::text[]),
    ('a1b2c3d4-0006-4a00-8000-000000000006'::uuid, array['overland', 'hiking', 'camping']::text[])
  on conflict (user_id) do nothing;
end;
$$;

-- ---------------------------------------------------------------- retiring the test users
-- Delete them (profiles, rigs, preferences and itineraries go with them):
--   delete from auth.users where email like '%@tkadventures.test';
-- Or give one a new password:
--   update auth.users set encrypted_password = extensions.crypt('a-strong-new-password', extensions.gen_salt('bf'))
--    where email = 'kimugh@tkadventures.test';
