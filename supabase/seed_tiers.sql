-- Test-only tier assignment. Tyler Jeep is on the paid tier so both tiers can be demoed; every other test account is free.
update public.profiles p set tier = 'pro' from auth.users u where u.id = p.id and u.email = 'tylerjeep@tkadventures.test';
