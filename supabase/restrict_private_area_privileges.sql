-- TK Adventure Co.: restrict table privileges on private camp spots and saved areas.
-- Apply after supabase/saved_areas.sql and supabase/private_camp_spots.sql.
-- Both tables use SELECT, INSERT, UPDATE and DELETE for signed-in owners.
-- RLS policies remain unchanged. Safe to run more than once.

revoke all privileges on table public.private_camp_spots from public, anon, authenticated;
revoke all privileges on table public.saved_areas from public, anon, authenticated;

grant select, insert, update, delete on table public.private_camp_spots to authenticated;
grant select, insert, update, delete on table public.saved_areas to authenticated;
